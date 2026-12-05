import { resolveApiSession } from "@photobook/auth";
import { documentVersions, documents, projects } from "@photobook/db/schema";
import {
  applyPatches,
  assertDocumentSize,
  documentSchema,
  validateDocument,
  type DocumentPatch,
  type PhotoBookDocument,
} from "@photobook/document";
import { desc, eq } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";

import { HttpError, requireDatabase } from "../lib/http";
import { loadProject, requireProjectAccess } from "../lib/project-service";
import {
  documentBodySchema,
  documentConflictSchema,
  documentPatchBodySchema,
  documentResponseSchema,
  documentVersionsResponseSchema,
  problemResponses,
  projectParamsSchema,
} from "../schemas";

const SNAPSHOT_EVERY = 10;

function parseIfMatch(value: string | string[] | undefined): number | null {
  if (!value) return null;
  const raw = Array.isArray(value) ? value[0] : value;
  if (!raw) return null;
  const cleaned = raw.trim().replace(/^W\//, "").replaceAll('"', "");
  if (cleaned === "*") return 0;
  const parsed = Number(cleaned);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : null;
}

function validateIncoming(input: unknown, projectId: string): PhotoBookDocument {
  const parsed = documentSchema.safeParse(input);
  if (!parsed.success) {
    throw new HttpError(
      400,
      `The document is invalid: ${parsed.error.issues
        .slice(0, 4)
        .map((issue) => `${issue.path.join(".") || "document"}: ${issue.message}`)
        .join("; ")}`,
    );
  }
  if (parsed.data.projectId !== projectId) {
    throw new HttpError(400, "The document belongs to a different project.");
  }
  const issues = validateDocument(parsed.data);
  if (issues.length > 0) {
    throw new HttpError(400, issues.map((issue) => issue.message).join(" "));
  }
  try {
    assertDocumentSize(parsed.data);
  } catch (cause) {
    throw new HttpError(400, cause instanceof Error ? cause.message : "The document is too large.");
  }
  return parsed.data;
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

      const baseRevision = parseIfMatch(request.headers["if-match"]);
      if (baseRevision === null) {
        throw new HttpError(400, "Send an If-Match header with the revision you started from.");
      }
      const incoming = validateIncoming(request.body.document, request.params.id);
      const now = new Date();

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

        if (nextRevision % SNAPSHOT_EVERY === 0) {
          await tx.insert(documentVersions).values({
            documentId: existing.id,
            revision: nextRevision,
            document: saved as unknown as Record<string, unknown>,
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

      const baseRevision = parseIfMatch(request.headers["if-match"]);
      if (baseRevision === null) {
        throw new HttpError(400, "Send an If-Match header with the revision you started from.");
      }
      const now = new Date();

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
        if (nextRevision % SNAPSHOT_EVERY === 0) {
          await tx.insert(documentVersions).values({
            documentId: existing.id,
            revision: nextRevision,
            document: saved as unknown as Record<string, unknown>,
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

      const [document] = await db
        .select({ id: documents.id })
        .from(documents)
        .where(eq(documents.projectId, request.params.id))
        .limit(1);
      reply.header("cache-control", "no-store");
      if (!document) return { items: [] };
      const versions = await db
        .select({ revision: documentVersions.revision, createdAt: documentVersions.createdAt })
        .from(documentVersions)
        .where(eq(documentVersions.documentId, document.id))
        .orderBy(desc(documentVersions.revision));
      return {
        items: versions.map((version) => ({
          revision: version.revision,
          createdAt: version.createdAt.toISOString(),
        })),
      };
    },
  );
};
