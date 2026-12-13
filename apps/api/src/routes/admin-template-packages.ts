import { eq } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";

import { assertSameOrigin, resolvePrivilegedSession } from "../lib/admin-security";
import { HttpError, requireDatabase } from "../lib/http";
import { enqueueTemplateAssetProcessing } from "../lib/queue";
import { requireStorage } from "../lib/storage";
import {
  exportTemplatePackage,
  importTemplatePackage,
  PackageValidationError,
} from "../lib/template-package";
import { templates } from "@photobook/db/schema";
import { problemResponses } from "../schemas";

const previewSchema = z.object({
  dryRun: z.boolean(),
  templates: z.array(
    z.object({
      sourceId: z.string(),
      slug: z.string(),
      name: z.string(),
      action: z.enum(["create", "rename", "skip"]),
      nextSlug: z.string(),
      assetCount: z.number().int(),
    }),
  ),
  assets: z.object({
    created: z.number().int(),
    reused: z.number().int(),
    missingFiles: z.number().int(),
  }),
  warnings: z.array(z.string()),
  createdTemplateIds: z.array(z.string()),
});

function packageError(error: unknown): never {
  if (error instanceof PackageValidationError) {
    throw new HttpError(400, error.message);
  }
  throw error;
}

interface PackagePart {
  mimetype: string;
  filename: string;
  toBuffer: () => Promise<Buffer>;
}

interface PackageRequest {
  file: () => Promise<PackagePart | undefined>;
}

async function readPackage(request: PackageRequest) {
  const part = await request.file();
  if (!part) throw new HttpError(400, "Choose a template package zip.");
  if (!part.mimetype.includes("zip") && !part.filename.endsWith(".zip")) {
    throw new HttpError(400, "Template packages must be zip files.");
  }
  const bytes = await part.toBuffer();
  if (bytes.byteLength === 0) throw new HttpError(400, "The package is empty.");
  return bytes;
}

export const adminTemplatePackageRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/templates/export",
    {
      schema: {
        tags: ["admin-template-packages"],
        summary: "Export one template or all published templates as a zip package",
        querystring: z.object({
          templateId: z.uuid().optional(),
          slug: z.string().max(120).optional(),
          scope: z.enum(["template", "published"]).default("template"),
        }),
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      await resolvePrivilegedSession(request, db);
      let templateIds: string[] | undefined;
      if (request.query.scope === "template") {
        if (request.query.templateId) {
          templateIds = [request.query.templateId];
        } else if (request.query.slug) {
          const [row] = await db
            .select({ id: templates.id })
            .from(templates)
            .where(eq(templates.slug, request.query.slug))
            .limit(1);
          if (!row) throw new HttpError(404, "Template not found.");
          templateIds = [row.id];
        } else {
          throw new HttpError(400, "Choose a template to export.");
        }
      }
      const result = await exportTemplatePackage(db, requireStorage(), {
        ...(templateIds ? { templateIds } : {}),
        publishedOnly: request.query.scope === "published",
      }).catch(packageError);
      reply.header("cache-control", "no-store");
      reply.header("content-type", "application/zip");
      reply.header("content-disposition", `attachment; filename="${result.filename}"`);
      return reply.send(Buffer.from(result.bytes));
    },
  );

  app.post(
    "/templates/import/preview",
    {
      config: { rateLimit: { max: 10, timeWindow: "1 minute" } },
      bodyLimit: 250 * 1024 * 1024,
      schema: {
        tags: ["admin-template-packages"],
        summary: "Validate and preview a template package without writing records",
        querystring: z.object({
          conflictPolicy: z.enum(["rename", "skip", "fail"]).default("rename"),
        }),
        response: { 200: previewSchema, ...problemResponses },
      },
    },
    async (request) => {
      const db = requireDatabase(app);
      assertSameOrigin(request);
      await resolvePrivilegedSession(request, db);
      const bytes = await readPackage(request);
      const result = await importTemplatePackage(db, requireStorage(), {
        bytes,
        dryRun: true,
        conflictPolicy: request.query.conflictPolicy,
      }).catch(packageError);
      return result;
    },
  );

  app.post(
    "/templates/import",
    {
      config: { rateLimit: { max: 5, timeWindow: "1 minute" } },
      bodyLimit: 250 * 1024 * 1024,
      schema: {
        tags: ["admin-template-packages"],
        summary: "Import a validated template package as drafts",
        querystring: z.object({
          conflictPolicy: z.enum(["rename", "skip", "fail"]).default("rename"),
        }),
        response: { 200: previewSchema, ...problemResponses },
      },
    },
    async (request) => {
      const db = requireDatabase(app);
      assertSameOrigin(request);
      const session = await resolvePrivilegedSession(request, db);
      const bytes = await readPackage(request);
      const result = await importTemplatePackage(db, requireStorage(), {
        bytes,
        conflictPolicy: request.query.conflictPolicy,
        actorUserId: session.userId,
        requestId: request.id,
        enqueueAsset: enqueueTemplateAssetProcessing,
      }).catch(packageError);
      return result;
    },
  );
};
