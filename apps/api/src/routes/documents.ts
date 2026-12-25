import { resolveApiSession } from "@photobook/auth";
import { documentVersions, documents, projects, users } from "@photobook/db/schema";
import { applyPatches, type DocumentPatch, type PhotoBookDocument } from "@photobook/document";
import { and, desc, eq } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";

import { validateIncomingDocument as validateIncoming } from "../lib/document-validation";
import { HttpError, requireDatabase } from "../lib/http";
import {
  assertLoadedProjectEditable,
  auditStaffProjectView,
  loadProject,
  recordProjectActivity,
  requireProjectAccess,
} from "../lib/project-service";
import {
  documentBodySchema,
  documentConflictSchema,
  documentPatchBodySchema,
  documentResponseSchema,
  documentVersionsResponseSchema,
  problemResponses,
  projectDetailLockSchema,
  projectParamsSchema,
} from "../schemas";

const SNAPSHOT_EVERY = 10;

function staffEdit(
  project: Awaited<ReturnType<typeof loadProject>>,
  session: Awaited<ReturnType<typeof resolveApiSession>>,
): { actorUserId: string; actorRole: "designer" | "admin" } | null {
  if (session.kind !== "user") return null;
  if (session.role !== "designer" && session.role !== "admin") return null;
  if (project.project.userId === session.userId) return null;
  return { actorUserId: session.userId, actorRole: session.role };
}

function assertWritable(
  project: Awaited<ReturnType<typeof loadProject>>,
  session: Awaited<ReturnType<typeof resolveApiSession>>,
): void {
  assertLoadedProjectEditable(project);
  if (project.project.staffLockAt && session.kind === "user") {
    if (session.role === "designer" || session.role === "admin") return;
  }
  if (project.project.staffLockAt) {
    throw new HttpError(
      423,
      "A designer is reviewing this book. Editing is paused until they unlock it.",
    );
  }
}

function parseIfMatch(value: string | string[] | undefined): number | null {
  if (!value) return null;
  const raw = Array.isArray(value) ? value[0] : value;
  if (!raw) return null;
  const cleaned = raw.trim().replace(/^W\//, "").replaceAll('"', "");
  if (cleaned === "*") return 0;
  const parsed = Number(cleaned);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : null;
}

export const documentRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/projects/:id/document",
    {
      schema: {
        tags: ["documents"],
        summary: "Load the latest project document",
        params: projectParamsSchema,
        response: { 200: documentResponseSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const session = await resolveApiSession(db, request.headers.cookie);
      const project = await loadProject(db, request.params.id);
      requireProjectAccess(project, session);
      await auditStaffProjectView(db, project, session, "document.staff_view", request.id);

      const [row] = await db
        .select()
        .from(documents)
        .where(eq(documents.projectId, request.params.id))
        .limit(1);
      if (!row) throw new HttpError(404, "This project has no saved document yet.");

      reply.header("etag", `"${row.revision}"`);
      reply.header("cache-control", "no-store");
      return {
        document: row.document,
        revision: row.revision,
        updatedAt: row.updatedAt.toISOString(),
      };
    },
  );

  app.put(
    "/projects/:id/document",
    {
      schema: {
        tags: ["documents"],
        summary: "Save a document with optimistic concurrency",
        description:
          "Requires If-Match with the revision the client started from. Returns 409 with the current document on conflict.",
        params: projectParamsSchema,
        body: documentBodySchema,
        response: {
          ...problemResponses,
          200: documentResponseSchema,
          409: documentConflictSchema,
        },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const session = await resolveApiSession(db, request.headers.cookie);
      const project = await loadProject(db, request.params.id);
      requireProjectAccess(project, session);
      assertWritable(project, session);

      const baseRevision = parseIfMatch(request.headers["if-match"]);
      if (baseRevision === null) {
        throw new HttpError(400, "Send an If-Match header with the revision you started from.");
      }
      const incoming = validateIncoming(request.body.document, request.params.id);
      const now = new Date();
      const editor = staffEdit(project, session);

      const result = await db.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(documents)
          .where(eq(documents.projectId, request.params.id))
          .limit(1)
          .for("update");

        if (!existing) {
          if (baseRevision !== 0) {
            return {
              conflict: true as const,
              currentRevision: 0,
              document: null,
            };
          }
          const saved = { ...incoming, revision: 1, updatedAt: now.toISOString() };
          const [created] = await tx
            .insert(documents)
            .values({
              projectId: request.params.id,
              revision: 1,
              document: saved as unknown as Record<string, unknown>,
            })
            .returning();
          if (!created) throw new HttpError(500, "Could not create the document.");
          await tx.insert(documentVersions).values({
            documentId: created.id,
            revision: 1,
            document: saved as unknown as Record<string, unknown>,
            actorUserId: editor?.actorUserId ?? null,
            actorRole: editor?.actorRole ?? null,
          });
          await tx
            .update(projects)
            .set({ lastEditedAt: now, updatedAt: now })
            .where(eq(projects.id, request.params.id));
          return {
            conflict: false as const,
            document: saved,
            revision: 1,
            updatedAt: created.updatedAt.toISOString(),
          };
        }

        if (existing.revision !== baseRevision) {
          return {
            conflict: true as const,
            currentRevision: existing.revision,
            document: existing.document,
          };
        }

        const nextRevision = existing.revision + 1;
        const saved = { ...incoming, revision: nextRevision, updatedAt: now.toISOString() };
        const [updated] = await tx
          .update(documents)
          .set({
            revision: nextRevision,
            document: saved as unknown as Record<string, unknown>,
            updatedAt: now,
          })
          .where(eq(documents.id, existing.id))
          .returning();
        if (!updated) throw new HttpError(500, "Could not save the document.");

        if (nextRevision % SNAPSHOT_EVERY === 0 || editor) {
          await tx.insert(documentVersions).values({
            documentId: existing.id,
            revision: nextRevision,
            document: saved as unknown as Record<string, unknown>,
            actorUserId: editor?.actorUserId ?? null,
            actorRole: editor?.actorRole ?? null,
          });
        }
        await tx
          .update(projects)
          .set({ lastEditedAt: now, updatedAt: now })
          .where(eq(projects.id, request.params.id));

        return {
          conflict: false as const,
          document: saved,
          revision: nextRevision,
          updatedAt: updated.updatedAt.toISOString(),
        };
      });

      if (result.conflict) {
        return reply.status(409).send({
          type: "about:blank",
          title: "Conflict",
          status: 409,
          detail: "This document changed in another tab or device. Reload or keep your version.",
          instance: request.url,
          requestId: request.id,
          currentRevision: result.currentRevision,
          document: result.document,
        });
      }
      if (editor) {
        await recordProjectActivity(db, {
          projectId: project.project.id,
          type: "designer_edit",
          summary: "A designer edited the book",
          actorUserId: editor.actorUserId,
          actorRole: editor.actorRole,
          metadata: { revision: result.revision, mode: "replace" },
        });
      }

      reply.header("etag", `"${result.revision}"`);
      reply.header("cache-control", "no-store");
      return {
        document: result.document,
        revision: result.revision,
        updatedAt: result.updatedAt,
      };
    },
  );

  app.patch(
    "/projects/:id/document",
    {
      schema: {
        tags: ["documents"],
        summary: "Autosave document patches with optimistic concurrency",
        description:
          "Applies the client's Immer patch stream to the current document. Requires If-Match with the revision the patches were based on.",
        params: projectParamsSchema,
        body: documentPatchBodySchema,
        response: {
          ...problemResponses,
          200: documentResponseSchema,
          409: documentConflictSchema,
        },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const session = await resolveApiSession(db, request.headers.cookie);
      const project = await loadProject(db, request.params.id);
      requireProjectAccess(project, session);
      assertWritable(project, session);

      const baseRevision = parseIfMatch(request.headers["if-match"]);
      if (baseRevision === null) {
        throw new HttpError(400, "Send an If-Match header with the revision you started from.");
      }
      const now = new Date();
      const editor = staffEdit(project, session);

      const result = await db.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(documents)
          .where(eq(documents.projectId, request.params.id))
          .limit(1)
          .for("update");

        if (!existing) return { missing: true as const };
        if (existing.revision !== baseRevision) {
          return {
            conflict: true as const,
            currentRevision: existing.revision,
            document: existing.document,
          };
        }

        let patched: unknown;
        try {
          patched = applyPatches(
            existing.document as unknown as PhotoBookDocument,
            request.body.patches as DocumentPatch[],
          );
        } catch {
          throw new HttpError(400, "The autosave patch stream is invalid.");
        }
        const currentId = (existing.document as { id?: unknown }).id;
        if (
          currentId &&
          typeof patched === "object" &&
          patched !== null &&
          "id" in patched &&
          (patched as { id?: unknown }).id !== currentId
        ) {
          throw new HttpError(400, "The autosave patch may not change the document id.");
        }
        const incoming = validateIncoming(patched, request.params.id);
        const nextRevision = existing.revision + 1;
        const saved = { ...incoming, revision: nextRevision, updatedAt: now.toISOString() };
        const [updated] = await tx
          .update(documents)
          .set({
            revision: nextRevision,
            document: saved as unknown as Record<string, unknown>,
            updatedAt: now,
          })
          .where(eq(documents.id, existing.id))
          .returning();
        if (!updated) throw new HttpError(500, "Could not save the document.");
        if (nextRevision % SNAPSHOT_EVERY === 0 || editor) {
          await tx.insert(documentVersions).values({
            documentId: existing.id,
            revision: nextRevision,
            document: saved as unknown as Record<string, unknown>,
            actorUserId: editor?.actorUserId ?? null,
            actorRole: editor?.actorRole ?? null,
          });
        }
        await tx
          .update(projects)
          .set({ lastEditedAt: now, updatedAt: now })
          .where(eq(projects.id, request.params.id));
        return {
          conflict: false as const,
          document: saved,
          revision: nextRevision,
          updatedAt: updated.updatedAt.toISOString(),
        };
      });

      if ("missing" in result) {
        throw new HttpError(404, "This project has no saved document to patch.");
      }
      if (result.conflict) {
        return reply.status(409).send({
          type: "about:blank",
          title: "Conflict",
          status: 409,
          detail: "This document changed in another tab or device. Reload or keep your version.",
          instance: request.url,
          requestId: request.id,
          currentRevision: result.currentRevision,
          document: result.document,
        });
      }
      if (editor) {
        await recordProjectActivity(db, {
          projectId: project.project.id,
          type: "designer_edit",
          summary: "A designer edited the book",
          actorUserId: editor.actorUserId,
          actorRole: editor.actorRole,
          metadata: { revision: result.revision, mode: "patch" },
        });
      }
      reply.header("etag", `"${result.revision}"`);
      reply.header("cache-control", "no-store");
      return {
        document: result.document,
        revision: result.revision,
        updatedAt: result.updatedAt,
      };
    },
  );

  app.get(
    "/projects/:id/versions",
    {
      schema: {
        tags: ["documents"],
        summary: "List document snapshots",
        params: projectParamsSchema,
        response: { 200: documentVersionsResponseSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const session = await resolveApiSession(db, request.headers.cookie);
      const project = await loadProject(db, request.params.id);
      requireProjectAccess(project, session);
      const staffViewer =
        session.kind === "user" && (session.role === "designer" || session.role === "admin");

      const [document] = await db
        .select({ id: documents.id })
        .from(documents)
        .where(eq(documents.projectId, request.params.id))
        .limit(1);
      reply.header("cache-control", "no-store");
      if (!document) return { items: [] };
      const versions = await db
        .select({
          revision: documentVersions.revision,
          createdAt: documentVersions.createdAt,
          actorRole: documentVersions.actorRole,
          email: users.email,
        })
        .from(documentVersions)
        .leftJoin(users, eq(documentVersions.actorUserId, users.id))
        .where(eq(documentVersions.documentId, document.id))
        .orderBy(desc(documentVersions.revision));
      return {
        items: versions.map((version) => ({
          revision: version.revision,
          createdAt: version.createdAt.toISOString(),
          actorEmail: staffViewer ? version.email : null,
          actorRole: staffViewer ? version.actorRole : null,
          label: version.actorRole
            ? staffViewer
              ? `Designer edit${version.email ? ` · ${version.email}` : ""}`
              : "Designer edit"
            : "Autosave snapshot",
        })),
      };
    },
  );

  app.post(
    "/projects/:id/staff-lock",
    {
      schema: {
        tags: ["documents"],
        summary: "Pause customer editing while a designer reviews the book",
        params: projectParamsSchema,
        response: { 200: projectDetailLockSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const session = await resolveApiSession(db, request.headers.cookie);
      if (session.kind !== "user" || (session.role !== "designer" && session.role !== "admin")) {
        throw new HttpError(403, "Only staff can lock a project.");
      }
      const project = await loadProject(db, request.params.id);
      assertLoadedProjectEditable(project);
      await db
        .update(projects)
        .set({ staffLockUserId: session.userId, staffLockAt: new Date() })
        .where(eq(projects.id, project.project.id));
      await recordProjectActivity(db, {
        projectId: project.project.id,
        type: "designer_lock",
        summary: "A designer paused customer editing for review",
        actorUserId: session.userId,
        actorRole: session.role,
      });
      await auditStaffProjectView(db, project, session, "project.staff_lock", request.id);
      reply.header("cache-control", "no-store");
      return { locked: true, lockedAt: new Date().toISOString() };
    },
  );

  app.delete(
    "/projects/:id/staff-lock",
    {
      schema: {
        tags: ["documents"],
        summary: "Unlock customer editing",
        params: projectParamsSchema,
        response: { 200: projectDetailLockSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const session = await resolveApiSession(db, request.headers.cookie);
      if (session.kind !== "user" || (session.role !== "designer" && session.role !== "admin")) {
        throw new HttpError(403, "Only staff can unlock a project.");
      }
      const project = await loadProject(db, request.params.id);
      await db
        .update(projects)
        .set({ staffLockUserId: null, staffLockAt: null })
        .where(eq(projects.id, project.project.id));
      await recordProjectActivity(db, {
        projectId: project.project.id,
        type: "designer_unlock",
        summary: "A designer unlocked the book for customer editing",
        actorUserId: session.userId,
        actorRole: session.role,
      });
      await auditStaffProjectView(db, project, session, "project.staff_unlock", request.id);
      reply.header("cache-control", "no-store");
      return { locked: false, lockedAt: null };
    },
  );

  app.post(
    "/projects/:id/restore",
    {
      schema: {
        tags: ["documents"],
        summary: "Restore a snapshot as a new revision and keep the previous revision",
        params: projectParamsSchema,
        body: z.object({ revision: z.number().int().min(1) }),
        response: { 200: documentResponseSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const session = await resolveApiSession(db, request.headers.cookie);
      if (session.kind !== "user" || (session.role !== "designer" && session.role !== "admin")) {
        throw new HttpError(403, "Only staff can restore a snapshot.");
      }
      const project = await loadProject(db, request.params.id);
      assertLoadedProjectEditable(project);
      const [existing] = await db
        .select()
        .from(documents)
        .where(eq(documents.projectId, project.project.id))
        .limit(1);
      if (!existing) throw new HttpError(404, "This project has no saved document.");
      const [snapshot] = await db
        .select()
        .from(documentVersions)
        .where(
          and(
            eq(documentVersions.documentId, existing.id),
            eq(documentVersions.revision, request.body.revision),
          ),
        )
        .limit(1);
      if (!snapshot) throw new HttpError(404, "That snapshot does not exist.");
      const now = new Date();
      const nextRevision = existing.revision + 1;
      const restored = {
        ...(snapshot.document as unknown as PhotoBookDocument),
        revision: nextRevision,
        updatedAt: now.toISOString(),
      };
      const incoming = validateIncoming(restored, project.project.id);
      const [updated] = await db.transaction(async (tx) => {
        const [saved] = await tx
          .update(documents)
          .set({
            revision: nextRevision,
            document: incoming as unknown as Record<string, unknown>,
            updatedAt: now,
          })
          .where(eq(documents.id, existing.id))
          .returning();
        if (!saved) throw new HttpError(500, "Could not restore the snapshot.");
        await tx.insert(documentVersions).values({
          documentId: existing.id,
          revision: nextRevision,
          document: incoming as unknown as Record<string, unknown>,
          actorUserId: session.userId,
          actorRole: session.role === "admin" ? "admin" : "designer",
        });
        await tx
          .update(projects)
          .set({ lastEditedAt: now, updatedAt: now })
          .where(eq(projects.id, project.project.id));
        return [saved];
      });
      if (!updated) throw new HttpError(500, "Could not restore the snapshot.");
      await recordProjectActivity(db, {
        projectId: project.project.id,
        type: "designer_restore",
        summary: `A designer restored revision ${request.body.revision}`,
        actorUserId: session.userId,
        actorRole: session.role,
        metadata: { fromRevision: request.body.revision, revision: nextRevision },
      });
      await auditStaffProjectView(db, project, session, "project.staff_restore", request.id);
      reply.header("etag", `"${nextRevision}"`);
      reply.header("cache-control", "no-store");
      return {
        document: incoming as unknown as Record<string, unknown>,
        revision: nextRevision,
        updatedAt: updated.updatedAt.toISOString(),
      };
    },
  );
};
