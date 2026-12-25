import { createGuestSession, GUEST_COOKIE_NAME, resolveApiSession } from "@photobook/auth";
import {
  auditLog,
  featureFlags,
  photoDerivatives,
  photos,
  projectProductConfigs,
  projects,
} from "@photobook/db/schema";
import { and, asc, count, eq, isNull, sum } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { computePrintabilityMatrix, matrixKey } from "@photobook/document";
import { publicProductRules } from "@photobook/projects";

import { env } from "../env";
import { loadPrintOfferState } from "../lib/print-offers";
import { HttpError, requireDatabase } from "../lib/http";
import { withIdempotency } from "../lib/idempotency";
import {
  auditStaffProjectView,
  createProject,
  listProjects,
  loadProject,
  markProjectDeleted,
  ownerForSession,
  photoSummary,
  projectDetail,
  purgeProject,
  recordProjectActivity,
  assertLoadedProjectEditable,
  requireProjectAccess,
  updateProject,
} from "../lib/project-service";
import { enqueueProjectCleanup, enqueueProjectDuplication } from "../lib/queue";
import { processProjectDuplication, cleanFailedDuplication } from "@photobook/project-duplication";
import { bucketForDerivatives, bucketForOriginals, resolveStorage } from "../lib/storage";
import {
  changeProjectSize,
  projectSizeChangeContext,
  projectSizeOptions,
} from "../lib/size-change-service";
import {
  createProjectSchema,
  deleteResponseSchema,
  documentConflictSchema,
  problemResponses,
  productConfigSchema,
  projectConfigResponseSchema,
  projectSizeChangeContextResponseSchema,
  projectSizeOptionsResponseSchema,
  projectDetailSchema,
  projectParamsSchema,
  projectsResponseSchema,
  sizeChangeResponseSchema,
  updateProjectSchema,
} from "../schemas";

function guestCookie(token: string, maxAgeSeconds: number): string {
  const secure = env.NODE_ENV === "production" ? "; Secure" : "";
  return `${GUEST_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure}`;
}

async function writerSession(
  app: Parameters<FastifyPluginAsyncZod>[0],
  request: FastifyRequest,
  reply: FastifyReply,
) {
  const db = requireDatabase(app);
  const session = await resolveApiSession(db, request.headers.cookie);
  if (session.kind !== "anonymous") {
    return ownerForSession(session);
  }

  const guest = await createGuestSession(db, { ttlDays: env.GUEST_SESSION_TTL_DAYS });
  const maxAge = Math.max(1, Math.floor((guest.session.expiresAt.getTime() - Date.now()) / 1000));
  reply.header("set-cookie", guestCookie(guest.token, maxAge));
  return { userId: null, guestSessionId: guest.session.id };
}

export const projectRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/project-config",
    {
      schema: {
        tags: ["projects"],
        summary: "Product rules and feature flags for project creation",
        response: { 200: projectConfigResponseSchema, ...problemResponses },
      },
    },
    async (_request, reply) => {
      const db = requireDatabase(app);
      const flags = await db.select().from(featureFlags);
      const state = await loadPrintOfferState(db);
      const matrix = computePrintabilityMatrix(state.rules);
      const enabled = new Set(
        state.combinations
          .filter((entry) => entry.enabled)
          .map((entry) => matrixKey(entry.sizeKey, entry.bindingKey, entry.coverKey)),
      );
      const availability = Object.fromEntries(
        Object.entries(matrix)
          .filter(([, result]) => result.applicable)
          .map(([key, result]) => [key, result.printable && enabled.has(key)]),
      );
      reply.header("cache-control", "no-store");
      return {
        rules: publicProductRules(state.rules),
        features: Object.fromEntries(flags.map((flag) => [flag.key, flag.enabled])),
        availability,
      };
    },
  );

  app.get(
    "/projects",
    {
      schema: {
        tags: ["projects"],
        summary: "List the current user's or guest's drafts",
        response: { 200: projectsResponseSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const session = await resolveApiSession(db, request.headers.cookie);
      reply.header("cache-control", "no-store");
      if (session.kind === "anonymous") return { items: [] };
      return { items: await listProjects(db, ownerForSession(session)) };
    },
  );

  app.post(
    "/projects",
    {
      config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
      schema: {
        tags: ["projects"],
        summary: "Create a draft project",
        description: "Requires an Idempotency-Key header. Anonymous callers get a guest cookie.",
        body: createProjectSchema,
        response: { 201: projectDetailSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const owner = await writerSession(app, request, reply);
      const projectId = await withIdempotency(request, reply, db, "project-create", async () => {
        const id = await createProject(
          db,
          owner,
          {
            templateSlug: request.body.templateSlug,
            title: request.body.title,
            config: request.body.config,
            autoFill: request.body.autoFill,
          },
          env.PROJECT_MAX_PER_OWNER,
        );
        const row = await loadProject(db, id);
        return { status: 201, body: await projectDetail(db, row) };
      });
      if (!projectId) return reply;
      return reply.status(201).send(projectId);
    },
  );

  app.get(
    "/projects/:id",
    {
      schema: {
        tags: ["projects"],
        summary: "Get a project with its photos",
        params: projectParamsSchema,
        response: { 200: projectDetailSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const session = await resolveApiSession(db, request.headers.cookie);
      const row = await loadProject(db, request.params.id);
      requireProjectAccess(row, session);
      await auditStaffProjectView(db, row, session, "project.staff_view", request.id);
      reply.header("cache-control", "no-store");
      return projectDetail(db, row, {
        userId: session.kind === "user" ? session.userId : undefined,
        role: session.kind === "user" ? session.role : undefined,
      });
    },
  );

  app.patch(
    "/projects/:id",
    {
      schema: {
        tags: ["projects"],
        summary: "Update a project title or product configuration",
        params: projectParamsSchema,
        body: updateProjectSchema,
        response: { 200: projectDetailSchema, ...problemResponses },
      },
    },
    async (request) => {
      const db = requireDatabase(app);
      const session = await resolveApiSession(db, request.headers.cookie);
      const row = await loadProject(db, request.params.id);
      requireProjectAccess(row, session);
      assertLoadedProjectEditable(row);
      const staff =
        session.kind === "user" && (session.role === "designer" || session.role === "admin");
      if (row.project.staffLockAt && !staff) {
        throw new HttpError(
          423,
          "A designer is reviewing this book. Editing is paused until they unlock it.",
        );
      }
      await updateProject(db, request.params.id, request.body);
      if (
        session.kind === "user" &&
        (session.role === "designer" || session.role === "admin") &&
        row.project.userId !== session.userId
      ) {
        await recordProjectActivity(db, {
          projectId: row.project.id,
          type: "designer_edit",
          summary: `Updated ${Object.keys(request.body).join(", ")}`,
          actorUserId: session.userId,
          actorRole: session.role,
          metadata: { fields: Object.keys(request.body) },
        });
      }
      return projectDetail(db, await loadProject(db, request.params.id), {
        userId: session.kind === "user" ? session.userId : undefined,
        role: session.kind === "user" ? session.role : undefined,
      });
    },
  );

  app.get(
    "/projects/:id/size-change/options",
    {
      schema: {
        tags: ["projects"],
        summary: "List allowed and disabled book sizes for a project with reasons",
        params: projectParamsSchema,
        response: { 200: projectSizeOptionsResponseSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const session = await resolveApiSession(db, request.headers.cookie);
      const row = await loadProject(db, request.params.id);
      requireProjectAccess(row, session);
      const result = await projectSizeOptions(db, request.params.id);
      reply.header("cache-control", "no-store");
      return result;
    },
  );

  app.get(
    "/projects/:id/size-change/context",
    {
      schema: {
        tags: ["projects"],
        summary: "Load the approved template variants needed to map one size change",
        params: projectParamsSchema,
        querystring: z.object({ size: z.string().min(1).max(64) }),
        response: { 200: projectSizeChangeContextResponseSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const session = await resolveApiSession(db, request.headers.cookie);
      const row = await loadProject(db, request.params.id);
      requireProjectAccess(row, session);
      const result = await projectSizeChangeContext(db, request.params.id, request.query.size);
      reply.header("cache-control", "no-store");
      return result;
    },
  );

  app.post(
    "/projects/:id/size-change",
    {
      schema: {
        tags: ["projects"],
        summary: "Change the book size with validated geometric/template-variant mapping",
        description:
          "Never changes binding, cover type, page count or document content inventory. Returns the mapped document as one new revision.",
        params: projectParamsSchema,
        body: z.object({
          config: productConfigSchema,
          document: z.unknown().optional(),
          baseRevision: z.number().int().min(0).optional(),
        }),
        response: {
          ...problemResponses,
          200: sizeChangeResponseSchema,
          409: documentConflictSchema,
        },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const session = await resolveApiSession(db, request.headers.cookie);
      const row = await loadProject(db, request.params.id);
      requireProjectAccess(row, session);
      assertLoadedProjectEditable(row);
      const staff =
        session.kind === "user" && (session.role === "designer" || session.role === "admin");
      if (row.project.staffLockAt && !staff) {
        throw new HttpError(
          423,
          "A designer is reviewing this book. Editing is paused until they unlock it.",
        );
      }
      const result = await changeProjectSize(
        db,
        request.params.id,
        request.body.config,
        {
          userId: session.kind === "user" ? session.userId : null,
          role: session.kind === "user" ? session.role : null,
        },
        {
          ...(request.body.document !== undefined ? { document: request.body.document } : {}),
          ...(request.body.baseRevision !== undefined
            ? { expectedRevision: request.body.baseRevision }
            : {}),
        },
      );
      const mappedRow = await loadProject(db, request.params.id);
      const project = await projectDetail(db, mappedRow, {
        userId: session.kind === "user" ? session.userId : undefined,
        role: session.kind === "user" ? session.role : undefined,
      });
      reply.header("etag", `"${result.revision}"`);
      reply.header("cache-control", "no-store");
      return { ...result, project };
    },
  );

  app.delete(
    "/projects/:id",
    {
      schema: {
        tags: ["projects"],
        summary: "Delete a project and queue storage cleanup",
        params: projectParamsSchema,
        response: { 200: deleteResponseSchema, ...problemResponses },
      },
    },
    async (request) => {
      const db = requireDatabase(app);
      const session = await resolveApiSession(db, request.headers.cookie);
      const row = await loadProject(db, request.params.id);
      requireProjectAccess(row, session);
      assertLoadedProjectEditable(row);
      const staff =
        session.kind === "user" && (session.role === "designer" || session.role === "admin");
      if (row.project.staffLockAt && !staff) {
        throw new HttpError(
          423,
          "A designer is reviewing this book. Editing is paused until they unlock it.",
        );
      }
      if (row.project.duplicateState === "duplicating") {
        throw new HttpError(
          409,
          "Wait for this project's duplication to finish before deleting it.",
          {
            code: "project_duplicating",
          },
        );
      }
      const [child] = await db
        .select({ id: projects.id })
        .from(projects)
        .where(
          and(
            eq(projects.duplicateSourceProjectId, request.params.id),
            eq(projects.duplicateState, "duplicating"),
            isNull(projects.deletedAt),
          ),
        )
        .limit(1);
      if (child) {
        throw new HttpError(
          409,
          "A project is still being duplicated from this book. Try again shortly.",
          {
            code: "project_duplicating",
          },
        );
      }
      await markProjectDeleted(db, request.params.id);
      const queued = await enqueueProjectCleanup(request.params.id).catch(() => false);
      if (!queued) {
        await purgeProject(db, request.params.id);
        return { deleted: true as const, cleanup: "completed" as const };
      }
      return { deleted: true as const, cleanup: "queued" as const };
    },
  );

  app.get(
    "/projects/:id/events",
    {
      schema: {
        tags: ["projects"],
        summary: "Server-sent photo state updates with reconnect support",
        params: projectParamsSchema,
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const session = await resolveApiSession(db, request.headers.cookie);
      const row = await loadProject(db, request.params.id);
      requireProjectAccess(row, session);

      reply.hijack();
      const headers: Record<string, string> = {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache, no-transform",
        connection: "keep-alive",
        "x-accel-buffering": "no",
      };
      const origin = request.headers.origin;
      if (origin && env.CORS_ORIGINS.includes(origin)) {
        headers["access-control-allow-origin"] = origin;
        headers["access-control-allow-credentials"] = "true";
        headers.vary = "Origin";
      }
      reply.raw.writeHead(200, headers);
      reply.raw.write("retry: 3000\n\n");

      let closed = false;
      let lastPayload = "";
      let polling = false;

      const send = async () => {
        if (closed || polling) return;
        polling = true;
        try {
          const photoRows = await db
            .select()
            .from(photos)
            .where(eq(photos.projectId, request.params.id))
            .orderBy(asc(photos.createdAt));
          const items = await Promise.all(photoRows.map((photo) => photoSummary(db, photo)));
          const payload = JSON.stringify({ photos: items });
          if (payload !== lastPayload) {
            lastPayload = payload;
            reply.raw.write(`event: photos\ndata: ${payload}\n\n`);
          } else {
            reply.raw.write(": keep-alive\n\n");
          }
        } catch {
          reply.raw.write("event: error\ndata: {}\n\n");
        } finally {
          polling = false;
        }
      };

      await send();
      const timer = setInterval(() => void send(), 2_000);
      request.raw.on("close", () => {
        closed = true;
        clearInterval(timer);
      });
    },
  );
  async function ownerProjectCountAndBytes(
    db: ReturnType<typeof requireDatabase>,
    ownerRows: Array<{ userId: string | null; guestSessionId: string | null }>,
  ): Promise<{ projects: number; bytes: number }> {
    let totalProjects = 0;
    let totalBytes = 0;
    for (const owner of ownerRows) {
      const condition = owner.userId
        ? eq(projects.userId, owner.userId)
        : owner.guestSessionId
          ? eq(projects.guestSessionId, owner.guestSessionId)
          : undefined;
      if (!condition) continue;
      const [proj] = await db
        .select({ value: count() })
        .from(projects)
        .where(and(condition, isNull(projects.deletedAt)));
      totalProjects += Number(proj?.value ?? 0);
      const [orig] = await db
        .select({ value: sum(photos.originalSizeBytes) })
        .from(photos)
        .innerJoin(projects, eq(photos.projectId, projects.id))
        .where(and(condition, isNull(projects.deletedAt)));
      const [deriv] = await db
        .select({ value: sum(photoDerivatives.sizeBytes) })
        .from(photoDerivatives)
        .innerJoin(photos, eq(photoDerivatives.photoId, photos.id))
        .innerJoin(projects, eq(photos.projectId, projects.id))
        .where(and(condition, isNull(projects.deletedAt)));
      totalBytes += Number(orig?.value ?? 0) + Number(deriv?.value ?? 0);
    }
    return { projects: totalProjects, bytes: totalBytes };
  }

  async function sourceObjectBytes(
    db: ReturnType<typeof requireDatabase>,
    projectId: string,
  ): Promise<{ bytes: number; objects: number; photos: number }> {
    const [orig] = await db
      .select({ value: sum(photos.originalSizeBytes), n: count() })
      .from(photos)
      .where(eq(photos.projectId, projectId));
    const [deriv] = await db
      .select({ value: sum(photoDerivatives.sizeBytes), n: count() })
      .from(photoDerivatives)
      .innerJoin(photos, eq(photoDerivatives.photoId, photos.id))
      .where(eq(photos.projectId, projectId));
    const photoCount = Number(orig?.n ?? 0);
    return {
      bytes: Number(orig?.value ?? 0) + Number(deriv?.value ?? 0),
      objects: photoCount + Number(deriv?.n ?? 0),
      photos: photoCount,
    };
  }

  async function runDuplicationFallback(
    db: ReturnType<typeof requireDatabase>,
    projectId: string,
    sourceProjectId: string,
    sourceObjects = 0,
  ): Promise<void> {
    const storage = resolveStorage();
    if (!storage) {
      if (sourceObjects === 0) {
        const noopStorage = {
          getObject: async () => new Uint8Array(),
          putObject: async () => undefined,
          headObject: async () => ({ sizeBytes: 0, mimeType: null }),
          deletePrefix: async () => 0,
        };
        await processProjectDuplication({
          db,
          storage: noopStorage,
          projectId,
          sourceProjectId,
          originalsBucket: "luma-originals",
          derivativesBucket: "luma-derivatives",
        }).catch(async (error: unknown) => {
          await db
            .update(projects)
            .set({
              duplicateState: "failed",
              duplicateError: error instanceof Error ? error.message : "Duplication failed.",
              duplicateFinishedAt: new Date(),
            })
            .where(eq(projects.id, projectId));
        });
        return;
      }
      await db
        .update(projects)
        .set({
          duplicateState: "failed",
          duplicateError: "Object storage is not configured.",
          duplicateFinishedAt: new Date(),
        })
        .where(eq(projects.id, projectId));
      return;
    }
    try {
      await processProjectDuplication({
        db,
        storage,
        projectId,
        sourceProjectId,
        originalsBucket: bucketForOriginals(),
        derivativesBucket: bucketForDerivatives(),
        onProgress: async (progress, total) => {
          await db
            .update(projects)
            .set({ duplicateProgress: progress, duplicateTotal: total })
            .where(eq(projects.id, projectId));
        },
      });
    } catch (error) {
      await cleanFailedDuplication({
        db,
        storage,
        projectId,
        originalsBucket: bucketForOriginals(),
        derivativesBucket: bucketForDerivatives(),
        error: error instanceof Error ? error.message : "Duplication failed.",
      });
    }
  }

  app.post(
    "/projects/:id/duplicate",
    {
      config: { rateLimit: { max: 10, timeWindow: "1 minute" } },
      schema: {
        tags: ["projects"],
        summary: "Duplicate a project into an isolated copy (including ordered books)",
        params: projectParamsSchema,
        response: { 201: projectDetailSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const session = await resolveApiSession(db, request.headers.cookie);
      const row = await loadProject(db, request.params.id);
      requireProjectAccess(row, session);
      if (row.project.duplicateState === "duplicating") {
        throw new HttpError(409, "Wait for the current duplication to finish.", {
          code: "project_duplicating",
        });
      }
      if (row.project.duplicateState === "failed") {
        throw new HttpError(
          409,
          "This copy failed. Delete it or retry it before duplicating again.",
          {
            code: "duplicate_failed",
          },
        );
      }
      const owners = row.project.userId
        ? [{ userId: row.project.userId, guestSessionId: null }]
        : [{ userId: null, guestSessionId: row.project.guestSessionId }];
      const usage = await ownerProjectCountAndBytes(db, owners);
      if (usage.projects >= env.PROJECT_MAX_PER_OWNER) {
        throw new HttpError(
          403,
          "You have reached the project limit. Delete a draft to make room.",
        );
      }
      const sourceSize = await sourceObjectBytes(db, row.project.id);
      if (usage.bytes + sourceSize.bytes > env.PROJECT_MAX_STORAGE_BYTES) {
        throw new HttpError(
          413,
          "Duplicating this project would exceed your storage limit. Delete a project or some photos first.",
          { code: "storage_quota_exceeded" },
        );
      }
      const newId = await db.transaction(async (tx) => {
        const now = new Date();
        const [created] = await tx
          .insert(projects)
          .values({
            userId: row.project.userId,
            guestSessionId: row.project.guestSessionId,
            templateId: row.project.templateId,
            templateVersionId: row.project.templateVersionId,
            title: `${row.project.title} (copy)`.slice(0, 120),
            status: "draft",
            productConfig: row.project.productConfig,
            autoFill: row.project.autoFill,
            lastEditedAt: now,
            duplicateState: "duplicating",
            duplicateProgress: 0,
            duplicateTotal: sourceSize.objects,
            duplicateSourceProjectId: row.project.id,
            duplicateStartedAt: now,
          })
          .returning({ id: projects.id });
        if (!created) throw new HttpError(500, "Could not duplicate the project.");
        if (row.config) {
          await tx.insert(projectProductConfigs).values({
            projectId: created.id,
            sizeKey: row.config.sizeKey,
            bindingKey: row.config.bindingKey,
            coverKey: row.config.coverKey,
            pageCount: row.config.pageCount,
            sizeSnapshot: row.config.sizeSnapshot,
            productionSnapshot: row.config.productionSnapshot,
          });
        }
        await tx.insert(auditLog).values({
          actorUserId: session.kind === "user" ? session.userId : null,
          action: "project.duplicate.start",
          entityType: "project",
          entityId: created.id,
          metadata: { sourceProjectId: row.project.id, objects: sourceSize.objects },
        });
        return created.id;
      });
      const queued = await enqueueProjectDuplication({
        projectId: newId,
        sourceProjectId: row.project.id,
      }).catch(() => false);
      if (!queued) await runDuplicationFallback(db, newId, row.project.id, sourceSize.objects);
      const duplicated = await loadProject(db, newId);
      reply.status(201).header("cache-control", "no-store");
      return projectDetail(db, duplicated, {
        userId: session.kind === "user" ? session.userId : undefined,
        role: session.kind === "user" ? session.role : undefined,
      });
    },
  );

  app.post(
    "/projects/:id/duplicate/retry",
    {
      config: { rateLimit: { max: 10, timeWindow: "1 minute" } },
      schema: {
        tags: ["projects"],
        summary: "Retry a failed project duplication",
        params: projectParamsSchema,
        response: { 200: projectDetailSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const session = await resolveApiSession(db, request.headers.cookie);
      const row = await loadProject(db, request.params.id);
      requireProjectAccess(row, session);
      if (row.project.duplicateState !== "failed" || !row.project.duplicateSourceProjectId) {
        throw new HttpError(409, "This project did not fail duplication.", {
          code: "not_failed_duplicate",
        });
      }
      const source = await loadProject(db, row.project.duplicateSourceProjectId);
      const sourceSize = await sourceObjectBytes(db, source.project.id);
      await db
        .update(projects)
        .set({
          duplicateState: "duplicating",
          duplicateProgress: 0,
          duplicateTotal: sourceSize.objects,
          duplicateError: null,
          duplicateStartedAt: new Date(),
          duplicateFinishedAt: null,
        })
        .where(eq(projects.id, row.project.id));
      const queued = await enqueueProjectDuplication({
        projectId: row.project.id,
        sourceProjectId: source.project.id,
      }).catch(() => false);
      if (!queued)
        await runDuplicationFallback(db, row.project.id, source.project.id, sourceSize.objects);
      reply.header("cache-control", "no-store");
      return projectDetail(db, await loadProject(db, row.project.id), {
        userId: session.kind === "user" ? session.userId : undefined,
        role: session.kind === "user" ? session.role : undefined,
      });
    },
  );
};
