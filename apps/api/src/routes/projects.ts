import { createGuestSession, GUEST_COOKIE_NAME, resolveApiSession } from "@photobook/auth";
import { featureFlags, photos } from "@photobook/db/schema";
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
};
