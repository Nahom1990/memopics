import { createGuestSession, GUEST_COOKIE_NAME, resolveApiSession } from "@photobook/auth";
import {
  documentVersions,
  documents,
  featureFlags,
  photoDerivatives,
  photos,
  projectProductConfigs,
  projects,
} from "@photobook/db/schema";
import { asc, eq } from "drizzle-orm";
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
import { enqueueProjectCleanup } from "../lib/queue";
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
  app.post(
    "/projects/:id/duplicate",
    {
      config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
      schema: {
        tags: ["projects"],
        summary: "Duplicate a project (including an ordered book) to make changes",
        params: projectParamsSchema,
        response: { 201: projectDetailSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const session = await resolveApiSession(db, request.headers.cookie);
      const row = await loadProject(db, request.params.id);
      requireProjectAccess(row, session);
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
        const sourcePhotos = await tx
          .select()
          .from(photos)
          .where(eq(photos.projectId, row.project.id));
        const photoMap = new Map<string, string>();
        const derivativeRows: Array<typeof photoDerivatives.$inferInsert> = [];
        for (const photo of sourcePhotos) {
          const [copy] = await tx
            .insert(photos)
            .values({
              projectId: created.id,
              originalBucket: photo.originalBucket,
              originalKey: `${photo.originalKey}.copy-${now.getTime()}`,
              originalFilename: photo.originalFilename,
              originalSizeBytes: photo.originalSizeBytes,
              declaredMimeType: photo.declaredMimeType,
              detectedMimeType: photo.detectedMimeType,
              state: photo.state,
              width: photo.width,
              height: photo.height,
              capturedAt: photo.capturedAt,
              cameraMake: photo.cameraMake,
              cameraModel: photo.cameraModel,
              lens: photo.lens,
              exif: photo.exif,
              perceptualHash: photo.perceptualHash,
              blurScore: photo.blurScore,
              exposure: photo.exposure,
              dominantColors: photo.dominantColors,
              dpi: photo.dpi,
              warnings: photo.warnings,
              faceBoxes: photo.faceBoxes,
              processedAt: photo.processedAt,
            })
            .returning({ id: photos.id });
          if (!copy) continue;
          photoMap.set(photo.id, copy.id);
          const derivatives = await tx
            .select()
            .from(photoDerivatives)
            .where(eq(photoDerivatives.photoId, photo.id));
          for (const derivative of derivatives) {
            derivativeRows.push({
              photoId: copy.id,
              kind: derivative.kind,
              bucket: derivative.bucket,
              objectKey: derivative.objectKey,
              mimeType: derivative.mimeType,
              width: derivative.width,
              height: derivative.height,
              sizeBytes: derivative.sizeBytes,
            });
          }
        }
        if (derivativeRows.length > 0) await tx.insert(photoDerivatives).values(derivativeRows);
        const [sourceDocument] = await tx
          .select()
          .from(documents)
          .where(eq(documents.projectId, row.project.id))
          .limit(1);
        let revision = 0;
        if (sourceDocument) {
          const remap = (value: unknown): unknown => {
            if (typeof value === "string") return photoMap.get(value) ?? value;
            if (Array.isArray(value)) return value.map(remap);
            if (value && typeof value === "object") {
              const record = value as Record<string, unknown>;
              const next: Record<string, unknown> = {};
              for (const [key, child] of Object.entries(record)) {
                next[key] =
                  key === "photoId" && typeof child === "string"
                    ? (photoMap.get(child) ?? child)
                    : remap(child);
              }
              return next;
            }
            return value;
          };
          const [doc] = await tx
            .insert(documents)
            .values({
              projectId: created.id,
              document: {
                ...(remap(sourceDocument.document) as Record<string, unknown>),
                revision: 1,
                updatedAt: now.toISOString(),
              },
              revision: 1,
              updatedAt: now,
            })
            .returning({ revision: documents.revision });
          revision = doc?.revision ?? 1;
          await tx.insert(documentVersions).values({
            documentId: (
              await tx
                .select({ id: documents.id })
                .from(documents)
                .where(eq(documents.projectId, created.id))
                .limit(1)
            )[0]!.id,
            revision,
            document: {
              ...(remap(sourceDocument.document) as Record<string, unknown>),
              revision,
              updatedAt: now.toISOString(),
            },
            actorUserId: session.kind === "user" ? session.userId : null,
            actorRole: session.kind === "user" ? session.role : null,
          });
        }
        return created.id;
      });
      const duplicated = await loadProject(db, newId);
      reply.status(201).header("cache-control", "no-store");
      return projectDetail(db, duplicated, {
        userId: session.kind === "user" ? session.userId : undefined,
        role: session.kind === "user" ? session.role : undefined,
      });
    },
  );
};
