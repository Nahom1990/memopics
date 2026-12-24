import { createHash, randomBytes } from "node:crypto";

import { resolveApiSession } from "@photobook/auth";
import { documents, photos, projectShareLinks } from "@photobook/db/schema";
import { migrateDocument } from "@photobook/document";
import { and, desc, eq, isNull } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";

import { env } from "../env";
import { HttpError, requireDatabase } from "../lib/http";
import {
  assertLoadedProjectEditable,
  loadProject,
  photoSummary,
  requireProjectAccess,
} from "../lib/project-service";
import {
  problemResponses,
  projectParamsSchema,
  publicShareParamsSchema,
  publicShareResponseSchema,
  shareLinkCreateSchema,
  shareLinkParamsSchema,
  shareLinkSchema,
  shareRevokeResponseSchema,
  shareLinksResponseSchema,
} from "../schemas";

function publicWebUrl(): string {
  return (env.PUBLIC_WEB_URL ?? env.CORS_ORIGINS[0] ?? "http://localhost:3000").replace(/\/$/, "");
}

function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function publicDocument(document: Record<string, unknown>): Record<string, unknown> {
  const parsed = migrateDocument(document);
  const assets: Record<string, unknown> = {};
  for (const [id, asset] of Object.entries(parsed.assets)) {
    assets[id] = {
      photoId: asset.photoId,
      widthPx: asset.widthPx,
      heightPx: asset.heightPx,
    };
  }
  return {
    schemaVersion: parsed.schemaVersion,
    id: parsed.id,
    projectId: parsed.projectId,
    revision: parsed.revision,
    product: parsed.product,
    theme: parsed.theme,
    cover: parsed.cover,
    spreads: parsed.spreads,
    assets,
  };
}

function shareRow(row: typeof projectShareLinks.$inferSelect) {
  return {
    id: row.id,
    tokenPrefix: row.tokenPrefix,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    revokedAt: row.revokedAt?.toISOString() ?? null,
    viewCount: row.viewCount,
    lastViewedAt: row.lastViewedAt?.toISOString() ?? null,
  };
}

export const shareRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/projects/:id/share",
    {
      schema: {
        tags: ["sharing"],
        summary: "List read-only share links",
        params: projectParamsSchema,
        response: { 200: shareLinksResponseSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const session = await resolveApiSession(db, request.headers.cookie);
      const project = await loadProject(db, request.params.id);
      requireProjectAccess(project, session);
      reply.header("cache-control", "no-store");
      if (!env.SHARE_LINKS_ENABLED) return { items: [], enabled: false };
      const rows = await db
        .select()
        .from(projectShareLinks)
        .where(eq(projectShareLinks.projectId, request.params.id))
        .orderBy(desc(projectShareLinks.createdAt));
      return { items: rows.map(shareRow), enabled: true };
    },
  );

  app.post(
    "/projects/:id/share",
    {
      schema: {
        tags: ["sharing"],
        summary: "Create a revocable, expiring read-only share link",
        params: projectParamsSchema,
        body: shareLinkCreateSchema,
        response: { 201: shareLinkSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const session = await resolveApiSession(db, request.headers.cookie);
      const project = await loadProject(db, request.params.id);
      requireProjectAccess(project, session);
      assertLoadedProjectEditable(project);
      if (!env.SHARE_LINKS_ENABLED) {
        throw new HttpError(404, "Share links are not enabled.");
      }
      const [document] = await db
        .select({ id: documents.id })
        .from(documents)
        .where(eq(documents.projectId, request.params.id))
        .limit(1);
      if (!document) throw new HttpError(404, "Save the design before sharing it.");

      const token = randomBytes(32).toString("base64url");
      const days = request.body.expiresInDays ?? env.SHARE_LINK_TTL_DAYS;
      const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
      const [row] = await db
        .insert(projectShareLinks)
        .values({
          projectId: request.params.id,
          tokenHash: tokenHash(token),
          tokenPrefix: token.slice(0, 10),
          expiresAt,
        })
        .returning();
      if (!row) throw new HttpError(500, "Could not create the share link.");
      reply.status(201).header("cache-control", "no-store");
      return {
        ...shareRow(row),
        token,
        url: `${publicWebUrl()}/share/${token}`,
      };
    },
  );

  app.delete(
    "/projects/:id/share/:shareId",
    {
      schema: {
        tags: ["sharing"],
        summary: "Revoke a share link",
        params: shareLinkParamsSchema,
        response: { 200: shareRevokeResponseSchema, ...problemResponses },
      },
    },
    async (request) => {
      const db = requireDatabase(app);
      const session = await resolveApiSession(db, request.headers.cookie);
      const project = await loadProject(db, request.params.id);
      requireProjectAccess(project, session);
      const [updated] = await db
        .update(projectShareLinks)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(projectShareLinks.id, request.params.shareId),
            eq(projectShareLinks.projectId, request.params.id),
            isNull(projectShareLinks.revokedAt),
          ),
        )
        .returning({ id: projectShareLinks.id });
      if (!updated) throw new HttpError(404, "Share link not found.");
      return { revoked: true as const };
    },
  );

  app.get(
    "/share/:token",
    {
      config: { rateLimit: { max: 30, timeWindow: "1 minute" } },
      schema: {
        tags: ["sharing"],
        summary: "Load a read-only shared preview",
        description:
          "Public capability route. Returns preview derivatives only, never originals, EXIF, GPS or face boxes.",
        params: publicShareParamsSchema,
        response: { 200: publicShareResponseSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      reply.header("cache-control", "no-store, max-age=0");
      reply.header("x-robots-tag", "noindex, nofollow, noarchive");
      if (!env.SHARE_LINKS_ENABLED) {
        throw new HttpError(404, "Share links are not enabled.");
      }
      const db = requireDatabase(app);
      const [link] = await db
        .select()
        .from(projectShareLinks)
        .where(eq(projectShareLinks.tokenHash, tokenHash(request.params.token)))
        .limit(1);
      const now = new Date();
      if (!link || link.revokedAt || link.expiresAt <= now) {
        throw new HttpError(404, "This share link is no longer available.");
      }
      const project = await loadProject(db, link.projectId);
      const [documentRow] = await db
        .select({ document: documents.document })
        .from(documents)
        .where(eq(documents.projectId, link.projectId))
        .limit(1);
      if (!documentRow) throw new HttpError(404, "This design has no saved document.");

      const photoRows = await db.select().from(photos).where(eq(photos.projectId, link.projectId));
      const summaries = await Promise.all(photoRows.map((photo) => photoSummary(db, photo)));
      const photoItems = summaries
        .filter((photo) => photo.previewUrl)
        .map((photo) => ({
          id: photo.id,
          url: photo.previewUrl!,
          width: photo.width,
          height: photo.height,
        }));

      await db
        .update(projectShareLinks)
        .set({ lastViewedAt: now, viewCount: link.viewCount + 1 })
        .where(eq(projectShareLinks.id, link.id));

      return {
        title: project.project.title,
        expiresAt: link.expiresAt.toISOString(),
        document: publicDocument(documentRow.document),
        photos: photoItems,
      };
    },
  );
};
