import {
  defaultProductRules,
  declaredMimeFromFilename,
  extensionForAssetMime,
  planUploadParts,
  validateAssetUpload,
} from "@photobook/projects";
import type { Database } from "@photobook/db";
import {
  templateAssetUploads,
  templateAssetVersions,
  templateAssets,
  templateVersions,
  templates,
  type TemplateAsset,
} from "@photobook/db/schema";
import { and, desc, eq, gt, ilike, inArray, or, sql } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { z } from "zod";

import { env } from "../env";
import {
  assertSameOrigin,
  requireAdminMutation,
  resolvePrivilegedSession,
  writeAudit,
} from "../lib/admin-security";
import {
  assetUsage,
  cleanAssetFromDocument,
  documentAssetIds,
  loadAssetUsage,
  mapAdminAsset,
  templateAssetKinds,
  type AdminAssetView,
} from "../lib/admin-assets";
import { HttpError, requireDatabase } from "../lib/http";
import { enqueueTemplateAssetProcessing } from "../lib/queue";
import { sanitiseFilename } from "../lib/project-service";
import { bucketForDerivatives, bucketForOriginals, requireStorage } from "../lib/storage";
import { problemResponses } from "../schemas";

const assetKindSchema = z.enum(templateAssetKinds);
const licenceOptions = [
  "CC0 1.0",
  "CC BY 4.0",
  "CC BY-SA 4.0",
  "Unsplash License",
  "Pexels License",
  "Own work",
  "Purchased licence",
  "Other",
] as const;

const derivativeSchema = z.object({
  bucket: z.string(),
  key: z.string(),
  mimeType: z.string(),
  width: z.number(),
  height: z.number(),
  sizeBytes: z.number(),
});

const usageRefSchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  status: z.enum(["draft", "published", "unpublished", "archived"]),
});

const usageSchema = z.object({
  count: z.number().int(),
  published: z.array(usageRefSchema),
  templates: z.array(usageRefSchema),
});

const adminAssetSchema = z.object({
  id: z.string(),
  name: z.string(),
  kind: assetKindSchema,
  url: z.string(),
  thumbUrl: z.string(),
  previewUrl: z.string(),
  cardUrl: z.string(),
  editUrl: z.string(),
  socialUrl: z.string(),
  originalUrl: z.string().nullable(),
  mimeType: z.string(),
  sizeBytes: z.number().int(),
  widthPx: z.number().int().nullable(),
  heightPx: z.number().int().nullable(),
  licence: z.string(),
  licenceUrl: z.string().nullable(),
  attribution: z.string().nullable(),
  source: z.string().nullable(),
  tags: z.array(z.string()),
  publicUse: z.boolean(),
  sanitised: z.boolean(),
  processingState: z.enum(["uploading", "processing", "ready", "failed"]),
  currentVersion: z.number().int(),
  failureReason: z.string().nullable(),
  dpi: z.record(z.string(), z.unknown()),
  warnings: z.array(z.object({ code: z.string(), message: z.string() })),
  sanitisedRemoved: z.array(z.string()),
  originalFilename: z.string().nullable(),
  storageBucket: z.string().nullable(),
  storageKey: z.string().nullable(),
  detectedMimeType: z.string().nullable(),
  checksumSha256: z.string().nullable(),
  derivatives: z.record(z.string(), derivativeSchema),
  metadata: z.record(z.string(), z.unknown()),
  usage: usageSchema,
  isActive: z.boolean(),
  createdBy: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

const assetVersionSchema = z.object({
  id: z.string(),
  version: z.number().int(),
  originalFilename: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number().int(),
  widthPx: z.number().int().nullable(),
  heightPx: z.number().int().nullable(),
  checksumSha256: z.string().nullable(),
  warnings: z.array(z.object({ code: z.string(), message: z.string() })),
  dpi: z.record(z.string(), z.unknown()),
  metadata: z.record(z.string(), z.unknown()),
  createdBy: z.string().nullable(),
  createdAt: z.string(),
});

const signedPartSchema = z.object({
  partNumber: z.number().int(),
  sizeBytes: z.number().int(),
  url: z.string(),
});

const uploadInitResponseSchema = z.object({
  assetId: z.string(),
  uploadId: z.string(),
  version: z.number().int(),
  key: z.string(),
  partSizeBytes: z.number().int(),
  totalParts: z.number().int(),
  expiresAt: z.string(),
  parts: z.array(signedPartSchema),
});

const uploadMetadataSchema = z.object({
  name: z.string().trim().min(1).max(160),
  kind: assetKindSchema,
  licence: z.string().trim().min(1).max(160),
  licenceType: z.enum(licenceOptions).optional(),
  licenceUrl: z.string().url().max(2000).nullable().optional(),
  attribution: z.string().max(300).nullable().optional(),
  source: z.string().max(300).nullable().optional(),
  tags: z.array(z.string().trim().max(40)).max(20).default([]),
  publicUse: z.boolean().default(true),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

const uploadFileSchema = z.object({
  filename: z.string().min(1).max(255),
  mimeType: z.string().max(120).optional(),
  sizeBytes: z.number().int().positive(),
});

const replacementSchema = uploadFileSchema.extend({
  name: z.string().trim().min(1).max(160).optional(),
  licence: z.string().trim().min(1).max(160).optional(),
  licenceUrl: z.string().url().max(2000).nullable().optional(),
  attribution: z.string().max(300).nullable().optional(),
  source: z.string().max(300).nullable().optional(),
  tags: z.array(z.string().trim().max(40)).max(20).optional(),
  publicUse: z.boolean().optional(),
});

function assetUploadLimits() {
  return {
    maxPhotoBytes: env.ASSET_MAX_PHOTO_BYTES,
    maxSvgBytes: env.ASSET_MAX_SVG_BYTES,
  };
}

function uploadKey(assetId: string, version: number, mimeType: string): string {
  return `template-assets/${assetId}/v${version}/original.${extensionForAssetMime(mimeType)}`;
}

function uploadExpiry(): Date {
  return new Date(Date.now() + env.UPLOAD_SESSION_TTL_HOURS * 60 * 60 * 1000);
}

function partsFor(sizeBytes: number) {
  return planUploadParts(
    sizeBytes,
    defaultProductRules.upload.partSizeBytes,
    defaultProductRules.upload.maxPartCount,
  );
}

function cleanTags(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))].slice(0, 20);
}

async function signUploadParts(
  upload: typeof templateAssetUploads.$inferSelect,
  partNumbers: number[],
) {
  const plans = partsFor(upload.declaredSizeBytes);
  const byNumber = new Map(plans.map((plan) => [plan.partNumber, plan]));
  return Promise.all(
    partNumbers.map(async (partNumber) => {
      const plan = byNumber.get(partNumber);
      if (!plan) throw new HttpError(400, `Part ${partNumber} is outside this upload.`);
      return {
        partNumber,
        sizeBytes: plan.sizeBytes,
        url: await requireStorage().signPart({
          bucket: upload.bucket,
          key: upload.objectKey,
          uploadId: upload.s3UploadId,
          partNumber,
          sizeBytes: plan.sizeBytes,
          expiresInSeconds: env.UPLOAD_URL_EXPIRY_SECONDS,
        }),
      };
    }),
  );
}

async function beginUpload(input: {
  db: Database;
  session: { userId: string };
  asset: TemplateAsset;
  version: number;
  filename: string;
  mimeType: string;
  sizeBytes: number;
}) {
  const storage = requireStorage();
  const filename = sanitiseFilename(input.filename);
  const mimeType = declaredMimeFromFilename(filename, input.mimeType);
  const key = uploadKey(input.asset.id, input.version, mimeType);
  const created = await storage.createMultipartUpload({
    bucket: bucketForOriginals(),
    key,
    mimeType,
    metadata: {
      assetId: input.asset.id,
      version: String(input.version),
      originalFilename: filename,
    },
  });
  const plans = partsFor(input.sizeBytes);
  const [upload] = await input.db
    .insert(templateAssetUploads)
    .values({
      assetId: input.asset.id,
      version: input.version,
      s3UploadId: created.uploadId,
      bucket: bucketForOriginals(),
      objectKey: key,
      partSizeBytes: defaultProductRules.upload.partSizeBytes,
      totalParts: plans.length,
      declaredSizeBytes: input.sizeBytes,
      declaredMimeType: mimeType,
      expiresAt: uploadExpiry(),
      createdBy: input.session.userId,
    })
    .returning();
  if (!upload) throw new HttpError(500, "Could not create the upload session.");
  const parts = await signUploadParts(
    upload,
    plans.map((plan) => plan.partNumber),
  );
  return {
    assetId: input.asset.id,
    uploadId: upload.id,
    version: input.version,
    key,
    partSizeBytes: upload.partSizeBytes,
    totalParts: upload.totalParts,
    expiresAt: upload.expiresAt.toISOString(),
    parts,
  };
}

async function loadUpload(db: Database, uploadId: string, userId: string) {
  const [row] = await db
    .select({ upload: templateAssetUploads, asset: templateAssets })
    .from(templateAssetUploads)
    .innerJoin(templateAssets, eq(templateAssetUploads.assetId, templateAssets.id))
    .where(and(eq(templateAssetUploads.id, uploadId), eq(templateAssetUploads.createdBy, userId)))
    .limit(1);
  if (!row) throw new HttpError(404, "Upload not found.");
  return row;
}

function isPrivateIp(address: string): boolean {
  const version = isIP(address);
  if (version === 4) {
    const [a = 0, b = 0] = address.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      a >= 224
    );
  }
  if (version === 6) {
    const normalised = address.toLowerCase();
    return (
      normalised === "::1" ||
      normalised === "::" ||
      normalised.startsWith("fc") ||
      normalised.startsWith("fd") ||
      normalised.startsWith("fe8") ||
      normalised.startsWith("fe9") ||
      normalised.startsWith("fea") ||
      normalised.startsWith("feb") ||
      normalised.startsWith("ff")
    );
  }
  return true;
}

async function assertSafeRemoteUrl(value: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new HttpError(400, "Use a valid URL.");
  }
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new HttpError(400, "Only http(s) URLs can be imported.");
  }
  if (
    url.hostname === "localhost" ||
    url.hostname.endsWith(".localhost") ||
    url.hostname.endsWith(".local")
  ) {
    throw new HttpError(400, "Import URLs must be publicly reachable.");
  }
  const addresses = isIP(url.hostname)
    ? [{ address: url.hostname }]
    : await lookup(url.hostname, { all: true }).catch(() => []);
  if (addresses.length === 0 || addresses.some((entry) => isPrivateIp(entry.address))) {
    throw new HttpError(400, "Import URLs must resolve to a public address.");
  }
  return url;
}

async function fetchRemoteAsset(
  url: URL,
  maxBytes: number,
): Promise<{ bytes: Uint8Array; mimeType: string }> {
  let current = url;
  for (let redirect = 0; redirect < 4; redirect += 1) {
    current = await assertSafeRemoteUrl(current.toString());
    const response = await fetch(current, {
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
      headers: { accept: "image/*", "user-agent": "LumaAssetImporter/1.0" },
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location) throw new HttpError(400, "The import URL redirected without a location.");
      current = new URL(location, current);
      continue;
    }
    if (!response.ok) {
      throw new HttpError(400, `The import URL returned ${response.status}.`);
    }
    const contentLength = Number(response.headers.get("content-length") ?? 0);
    if (contentLength > maxBytes) {
      throw new HttpError(400, "The remote file is larger than the asset upload limit.");
    }
    if (!response.body) throw new HttpError(400, "The import URL returned no file.");
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new HttpError(400, "The remote file is larger than the asset upload limit.");
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return {
      bytes,
      mimeType: response.headers.get("content-type")?.split(";")[0]?.trim() ?? "",
    };
  }
  throw new HttpError(400, "The import URL redirected too many times.");
}

function versionsFor(rows: Array<typeof templateAssetVersions.$inferSelect>) {
  return rows.map((row) => ({
    id: row.id,
    version: row.version,
    originalFilename: row.originalFilename,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    widthPx: row.widthPx,
    heightPx: row.heightPx,
    checksumSha256: row.checksumSha256,
    warnings: Array.isArray(row.warnings)
      ? row.warnings.filter(
          (warning): warning is { code: string; message: string } =>
            typeof warning === "object" &&
            warning !== null &&
            typeof (warning as { code?: unknown }).code === "string" &&
            typeof (warning as { message?: unknown }).message === "string",
        )
      : [],
    dpi: row.dpi,
    metadata: row.metadata,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
  }));
}

export const adminAssetRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/assets",
    {
      schema: {
        tags: ["admin-assets"],
        summary: "List reusable template assets, licences and signed preview URLs",
        querystring: z.object({
          kind: assetKindSchema.optional(),
          q: z.string().max(120).optional(),
          tag: z.string().max(40).optional(),
          licence: z.string().max(160).optional(),
          usage: z.enum(["used", "unused"]).optional(),
          includeArchived: z.coerce.boolean().default(false),
          limit: z.coerce.number().int().min(1).max(500).default(200),
        }),
        response: {
          200: z.object({ items: z.array(adminAssetSchema), total: z.number().int() }),
          ...problemResponses,
        },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      await resolvePrivilegedSession(request, db);
      const conditions = [];
      if (!request.query.includeArchived) conditions.push(eq(templateAssets.isActive, true));
      if (request.query.kind) conditions.push(eq(templateAssets.kind, request.query.kind));
      if (request.query.q) {
        const term = `%${request.query.q.trim()}%`;
        conditions.push(
          or(
            ilike(templateAssets.name, term),
            ilike(templateAssets.licence, term),
            ilike(templateAssets.attribution, term),
            ilike(templateAssets.source, term),
          )!,
        );
      }
      if (request.query.tag) {
        conditions.push(
          sql`${templateAssets.tags} @> ${JSON.stringify([request.query.tag])}::jsonb`,
        );
      }
      if (request.query.licence) {
        conditions.push(ilike(templateAssets.licence, `%${request.query.licence.trim()}%`));
      }
      const [rows, usage] = await Promise.all([
        db
          .select()
          .from(templateAssets)
          .where(conditions.length > 0 ? and(...conditions) : undefined)
          .orderBy(desc(templateAssets.createdAt))
          .limit(request.query.limit),
        loadAssetUsage(db),
      ]);
      const filtered =
        request.query.usage === "used"
          ? rows.filter((row) => (usage.get(row.id)?.count ?? 0) > 0)
          : request.query.usage === "unused"
            ? rows.filter((row) => (usage.get(row.id)?.count ?? 0) === 0)
            : rows;
      const items = await Promise.all(
        filtered.map((row) =>
          mapAdminAsset(row, usage.get(row.id) ?? { count: 0, published: [], templates: [] }),
        ),
      );
      reply.header("cache-control", "no-store");
      return { items, total: items.length };
    },
  );

  app.post(
    "/assets/uploads",
    {
      config: { rateLimit: { max: 30, timeWindow: "1 minute" } },
      schema: {
        tags: ["admin-assets"],
        summary: "Initialise a direct multipart upload for an asset library file",
        body: uploadFileSchema.merge(uploadMetadataSchema),
        response: { 201: uploadInitResponseSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      assertSameOrigin(request);
      const session = await resolvePrivilegedSession(request, db);
      const mimeType = declaredMimeFromFilename(request.body.filename, request.body.mimeType);
      const validation = validateAssetUpload(
        {
          filename: request.body.filename,
          mimeType,
          sizeBytes: request.body.sizeBytes,
        },
        assetUploadLimits(),
      );
      if (validation) throw new HttpError(400, validation);
      const [total] = await db
        .select({ bytes: sql<string>`coalesce(sum(${templateAssets.sizeBytes}), 0)` })
        .from(templateAssets);
      if (Number(total?.bytes ?? 0) + request.body.sizeBytes > env.ASSET_LIBRARY_QUOTA_BYTES) {
        throw new HttpError(413, "The asset library has reached its storage quota.");
      }

      const [asset] = await db
        .insert(templateAssets)
        .values({
          name: request.body.name,
          kind: request.body.kind,
          url: "",
          mimeType,
          sizeBytes: request.body.sizeBytes,
          licence: request.body.licence,
          licenceUrl: request.body.licenceUrl ?? null,
          attribution: request.body.attribution ?? null,
          source: request.body.source ?? request.body.licenceType ?? null,
          tags: cleanTags(request.body.tags),
          publicUse: request.body.publicUse,
          originalFilename: sanitiseFilename(request.body.filename),
          processingState: "uploading",
          currentVersion: 1,
          metadata: request.body.metadata ?? {},
          createdBy: session.userId,
        })
        .returning();
      if (!asset) throw new HttpError(500, "Could not create the asset.");

      try {
        await db.insert(templateAssetVersions).values({
          assetId: asset.id,
          version: 1,
          originalFilename: sanitiseFilename(request.body.filename),
          bucket: bucketForOriginals(),
          objectKey: "pending",
          mimeType,
          sizeBytes: request.body.sizeBytes,
          createdBy: session.userId,
        });
        const upload = await beginUpload({
          db,
          session,
          asset,
          version: 1,
          filename: request.body.filename,
          mimeType,
          sizeBytes: request.body.sizeBytes,
        });
        // Store the final key on the version so export/import and repair jobs
        // can find the immutable original even before processing completes.
        await db
          .update(templateAssetVersions)
          .set({ bucket: bucketForOriginals(), objectKey: upload.key })
          .where(
            and(eq(templateAssetVersions.assetId, asset.id), eq(templateAssetVersions.version, 1)),
          );
        await writeAudit(db, {
          actorUserId: session.userId,
          action: "template.asset.upload_init",
          entityType: "template_asset",
          entityId: asset.id,
          requestId: request.id,
          after: { name: asset.name, kind: asset.kind, licence: asset.licence },
        });
        reply.header("cache-control", "no-store");
        reply.code(201);
        return upload;
      } catch (error) {
        await db.delete(templateAssets).where(eq(templateAssets.id, asset.id));
        throw error;
      }
    },
  );

  app.post(
    "/assets/:id/uploads",
    {
      config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
      schema: {
        tags: ["admin-assets"],
        summary: "Upload a replacement file while keeping the asset id",
        params: z.object({ id: z.uuid() }),
        body: replacementSchema,
        response: { 201: uploadInitResponseSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      assertSameOrigin(request);
      const session = await resolvePrivilegedSession(request, db);
      const mimeType = declaredMimeFromFilename(request.body.filename, request.body.mimeType);
      const validation = validateAssetUpload(
        { filename: request.body.filename, mimeType, sizeBytes: request.body.sizeBytes },
        assetUploadLimits(),
      );
      if (validation) throw new HttpError(400, validation);
      const [asset] = await db
        .select()
        .from(templateAssets)
        .where(eq(templateAssets.id, request.params.id))
        .limit(1);
      if (!asset) throw new HttpError(404, "Asset not found.");
      if (!asset.isActive) throw new HttpError(409, "Restore the asset before replacing it.");

      const pending = await db
        .select()
        .from(templateAssetUploads)
        .where(
          and(
            eq(templateAssetUploads.assetId, asset.id),
            inArray(templateAssetUploads.state, ["initiated", "uploading"]),
          ),
        );
      for (const sessionRow of pending) {
        await requireStorage()
          .abortMultipartUpload({
            bucket: sessionRow.bucket,
            key: sessionRow.objectKey,
            uploadId: sessionRow.s3UploadId,
          })
          .catch(() => undefined);
        await db
          .update(templateAssetUploads)
          .set({ state: "aborted", updatedAt: new Date() })
          .where(eq(templateAssetUploads.id, sessionRow.id));
      }
      const maxVersion = await db
        .select({ version: sql<number>`max(${templateAssetVersions.version})` })
        .from(templateAssetVersions)
        .where(eq(templateAssetVersions.assetId, asset.id));
      const version = Number(maxVersion[0]?.version ?? asset.currentVersion) + 1;

      await db.insert(templateAssetVersions).values({
        assetId: asset.id,
        version,
        originalFilename: sanitiseFilename(request.body.filename),
        bucket: bucketForOriginals(),
        objectKey: "pending",
        mimeType,
        sizeBytes: request.body.sizeBytes,
        createdBy: session.userId,
      });
      await db
        .update(templateAssets)
        .set({
          ...(request.body.name ? { name: request.body.name } : {}),
          ...(request.body.licence ? { licence: request.body.licence } : {}),
          ...(request.body.licenceUrl !== undefined ? { licenceUrl: request.body.licenceUrl } : {}),
          ...(request.body.attribution !== undefined
            ? { attribution: request.body.attribution }
            : {}),
          ...(request.body.source !== undefined ? { source: request.body.source } : {}),
          ...(request.body.tags ? { tags: cleanTags(request.body.tags) } : {}),
          ...(request.body.publicUse !== undefined ? { publicUse: request.body.publicUse } : {}),
          processingState: "uploading",
          failureReason: null,
          updatedAt: new Date(),
        })
        .where(eq(templateAssets.id, asset.id));

      const upload = await beginUpload({
        db,
        session,
        asset,
        version,
        filename: request.body.filename,
        mimeType,
        sizeBytes: request.body.sizeBytes,
      });
      await db
        .update(templateAssetVersions)
        .set({ bucket: bucketForOriginals(), objectKey: upload.key })
        .where(
          and(
            eq(templateAssetVersions.assetId, asset.id),
            eq(templateAssetVersions.version, version),
          ),
        );
      await writeAudit(db, {
        actorUserId: session.userId,
        action: "template.asset.replace_init",
        entityType: "template_asset",
        entityId: asset.id,
        requestId: request.id,
        metadata: { version, filename: sanitiseFilename(request.body.filename) },
      });
      reply.header("cache-control", "no-store");
      reply.code(201);
      return upload;
    },
  );

  app.get(
    "/assets/uploads",
    {
      schema: {
        tags: ["admin-assets"],
        summary: "List incomplete asset uploads for refresh recovery",
        response: {
          200: z.object({
            items: z.array(
              z.object({
                uploadId: z.string(),
                assetId: z.string(),
                name: z.string(),
                kind: assetKindSchema,
                version: z.number().int(),
                filename: z.string(),
                sizeBytes: z.number().int(),
                partSizeBytes: z.number().int(),
                totalParts: z.number().int(),
                expiresAt: z.string(),
                uploadedParts: z.array(z.number().int()),
                thumbUrl: z.string(),
                processingState: z.enum(["uploading", "processing", "ready", "failed"]),
              }),
            ),
          }),
          ...problemResponses,
        },
      },
    },
    async (request) => {
      const db = requireDatabase(app);
      const session = await resolvePrivilegedSession(request, db);
      const rows = await db
        .select({ upload: templateAssetUploads, asset: templateAssets })
        .from(templateAssetUploads)
        .innerJoin(templateAssets, eq(templateAssetUploads.assetId, templateAssets.id))
        .where(
          and(
            eq(templateAssetUploads.createdBy, session.userId),
            inArray(templateAssetUploads.state, ["initiated", "uploading"]),
            gt(templateAssetUploads.expiresAt, new Date()),
          ),
        )
        .orderBy(desc(templateAssetUploads.createdAt));
      const storage = requireStorage();
      const items = await Promise.all(
        rows.map(async ({ upload, asset }) => {
          let uploadedParts: number[] = [];
          try {
            uploadedParts = (
              await storage.listParts({
                bucket: upload.bucket,
                key: upload.objectKey,
                uploadId: upload.s3UploadId,
              })
            ).map((part) => part.partNumber);
          } catch {
            uploadedParts = [];
          }
          const mapped = await mapAdminAsset(asset, { count: 0, published: [], templates: [] });
          return {
            uploadId: upload.id,
            assetId: asset.id,
            name: asset.name,
            kind: asset.kind,
            version: upload.version,
            filename: asset.originalFilename ?? "asset",
            sizeBytes: upload.declaredSizeBytes,
            partSizeBytes: upload.partSizeBytes,
            totalParts: upload.totalParts,
            expiresAt: upload.expiresAt.toISOString(),
            uploadedParts,
            thumbUrl: mapped.thumbUrl,
            processingState: asset.processingState,
          };
        }),
      );
      return { items };
    },
  );

  app.post(
    "/assets/uploads/:id/parts",
    {
      config: { rateLimit: { max: 120, timeWindow: "1 minute" } },
      schema: {
        tags: ["admin-assets"],
        summary: "Sign specific asset upload parts for resume",
        params: z.object({ id: z.uuid() }),
        body: z.object({
          partNumbers: z.array(z.number().int().min(1).max(10_000)).min(1).max(10_000),
        }),
        response: {
          200: z.object({
            parts: z.array(signedPartSchema),
            uploadedParts: z.array(z.number().int()),
          }),
          ...problemResponses,
        },
      },
    },
    async (request) => {
      const db = requireDatabase(app);
      assertSameOrigin(request);
      const session = await resolvePrivilegedSession(request, db);
      const { upload } = await loadUpload(db, request.params.id, session.userId);
      if (upload.state === "completed" || upload.state === "aborted") {
        throw new HttpError(409, "This upload is no longer active.");
      }
      const storage = requireStorage();
      const uploaded = await storage
        .listParts({ bucket: upload.bucket, key: upload.objectKey, uploadId: upload.s3UploadId })
        .catch(() => []);
      return {
        parts: await signUploadParts(upload, request.body.partNumbers),
        uploadedParts: uploaded.map((part) => part.partNumber),
      };
    },
  );

  app.post(
    "/assets/uploads/:id/complete",
    {
      config: { rateLimit: { max: 120, timeWindow: "1 minute" } },
      schema: {
        tags: ["admin-assets"],
        summary: "Complete an asset multipart upload and queue worker processing",
        params: z.object({ id: z.uuid() }),
        body: z.object({
          parts: z
            .array(
              z.object({
                partNumber: z.number().int().min(1).max(10_000),
                etag: z.string().min(1).max(200),
              }),
            )
            .max(10_000)
            .default([]),
        }),
        response: {
          200: z.object({
            assetId: z.string(),
            uploadId: z.string(),
            version: z.number().int(),
            processingState: z.literal("processing"),
          }),
          ...problemResponses,
        },
      },
    },
    async (request) => {
      const db = requireDatabase(app);
      assertSameOrigin(request);
      const session = await resolvePrivilegedSession(request, db);
      const { upload, asset } = await loadUpload(db, request.params.id, session.userId);
      if (upload.state === "completed") {
        return {
          assetId: asset.id,
          uploadId: upload.id,
          version: upload.version,
          processingState: "processing" as const,
        };
      }
      if (upload.state === "aborted" || upload.state === "expired") {
        throw new HttpError(409, "This upload is no longer active.");
      }
      const storage = requireStorage();
      const listed = await storage.listParts({
        bucket: upload.bucket,
        key: upload.objectKey,
        uploadId: upload.s3UploadId,
      });
      const parts = request.body.parts.length > 0 ? request.body.parts : listed;
      if (parts.length !== upload.totalParts) {
        throw new HttpError(400, "Upload all file parts before completing this upload.");
      }
      await storage.completeMultipartUpload({
        bucket: upload.bucket,
        key: upload.objectKey,
        uploadId: upload.s3UploadId,
        parts,
      });
      await db.transaction(async (tx) => {
        await tx
          .update(templateAssetUploads)
          .set({ state: "completed", updatedAt: new Date() })
          .where(eq(templateAssetUploads.id, upload.id));
        await tx
          .update(templateAssets)
          .set({ processingState: "processing", failureReason: null, updatedAt: new Date() })
          .where(eq(templateAssets.id, asset.id));
        await tx
          .update(templateAssetVersions)
          .set({
            bucket: upload.bucket,
            objectKey: upload.objectKey,
            mimeType: upload.declaredMimeType,
          })
          .where(
            and(
              eq(templateAssetVersions.assetId, asset.id),
              eq(templateAssetVersions.version, upload.version),
            ),
          );
      });
      await enqueueTemplateAssetProcessing({ assetId: asset.id, version: upload.version });
      await writeAudit(db, {
        actorUserId: session.userId,
        action: "template.asset.upload_complete",
        entityType: "template_asset",
        entityId: asset.id,
        requestId: request.id,
        metadata: { version: upload.version },
      });
      return {
        assetId: asset.id,
        uploadId: upload.id,
        version: upload.version,
        processingState: "processing" as const,
      };
    },
  );

  app.post(
    "/assets/uploads/:id/abort",
    {
      schema: {
        tags: ["admin-assets"],
        summary: "Cancel and abort an asset upload",
        params: z.object({ id: z.uuid() }),
        response: {
          200: z.object({ aborted: z.literal(true), assetId: z.string() }),
          ...problemResponses,
        },
      },
    },
    async (request) => {
      const db = requireDatabase(app);
      assertSameOrigin(request);
      const session = await resolvePrivilegedSession(request, db);
      const { upload, asset } = await loadUpload(db, request.params.id, session.userId);
      await requireStorage()
        .abortMultipartUpload({
          bucket: upload.bucket,
          key: upload.objectKey,
          uploadId: upload.s3UploadId,
        })
        .catch(() => undefined);
      await db
        .update(templateAssetUploads)
        .set({ state: "aborted", updatedAt: new Date() })
        .where(eq(templateAssetUploads.id, upload.id));
      if (upload.version === 1 && asset.currentVersion === 1 && !asset.storageKey) {
        await db.delete(templateAssets).where(eq(templateAssets.id, asset.id));
      } else {
        await db
          .update(templateAssets)
          .set({
            processingState: "ready",
            failureReason: null,
            updatedAt: new Date(),
          })
          .where(eq(templateAssets.id, asset.id));
      }
      await writeAudit(db, {
        actorUserId: session.userId,
        action: "template.asset.upload_abort",
        entityType: "template_asset",
        entityId: asset.id,
        requestId: request.id,
        metadata: { version: upload.version },
      });
      return { aborted: true as const, assetId: asset.id };
    },
  );

  app.get(
    "/assets/:id",
    {
      schema: {
        tags: ["admin-assets"],
        summary: "Asset detail, version history and signed preview URLs",
        params: z.object({ id: z.uuid() }),
        response: {
          200: z.object({
            asset: adminAssetSchema,
            versions: z.array(assetVersionSchema),
          }),
          ...problemResponses,
        },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      await resolvePrivilegedSession(request, db);
      const [asset] = await db
        .select()
        .from(templateAssets)
        .where(eq(templateAssets.id, request.params.id))
        .limit(1);
      if (!asset) throw new HttpError(404, "Asset not found.");
      const [usage, versionRows] = await Promise.all([
        assetUsage(db, asset.id),
        db
          .select()
          .from(templateAssetVersions)
          .where(eq(templateAssetVersions.assetId, asset.id))
          .orderBy(desc(templateAssetVersions.version)),
      ]);
      reply.header("cache-control", "no-store");
      return { asset: await mapAdminAsset(asset, usage), versions: versionsFor(versionRows) };
    },
  );

  app.patch(
    "/assets/:id",
    {
      schema: {
        tags: ["admin-assets"],
        summary: "Update asset metadata, licence or public-use settings",
        params: z.object({ id: z.uuid() }),
        body: z.object({
          name: z.string().trim().min(1).max(160).optional(),
          kind: assetKindSchema.optional(),
          licence: z.string().trim().min(1).max(160).optional(),
          licenceUrl: z.string().url().max(2000).nullable().optional(),
          attribution: z.string().max(300).nullable().optional(),
          source: z.string().max(300).nullable().optional(),
          tags: z.array(z.string().trim().max(40)).max(20).optional(),
          publicUse: z.boolean().optional(),
          isActive: z.boolean().optional(),
          metadata: z.record(z.string(), z.unknown()).optional(),
        }),
        response: { 200: adminAssetSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      assertSameOrigin(request);
      const session = await resolvePrivilegedSession(request, db);
      const [current] = await db
        .select()
        .from(templateAssets)
        .where(eq(templateAssets.id, request.params.id))
        .limit(1);
      if (!current) throw new HttpError(404, "Asset not found.");
      const [updated] = await db
        .update(templateAssets)
        .set({
          ...(request.body.name ? { name: request.body.name } : {}),
          ...(request.body.kind ? { kind: request.body.kind } : {}),
          ...(request.body.licence ? { licence: request.body.licence } : {}),
          ...(request.body.licenceUrl !== undefined ? { licenceUrl: request.body.licenceUrl } : {}),
          ...(request.body.attribution !== undefined
            ? { attribution: request.body.attribution }
            : {}),
          ...(request.body.source !== undefined ? { source: request.body.source } : {}),
          ...(request.body.tags ? { tags: cleanTags(request.body.tags) } : {}),
          ...(request.body.publicUse !== undefined ? { publicUse: request.body.publicUse } : {}),
          ...(request.body.isActive !== undefined ? { isActive: request.body.isActive } : {}),
          ...(request.body.metadata
            ? { metadata: { ...current.metadata, ...request.body.metadata } }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(templateAssets.id, current.id))
        .returning();
      if (!updated) throw new HttpError(500, "Could not update the asset.");
      await writeAudit(db, {
        actorUserId: session.userId,
        action: "template.asset.update",
        entityType: "template_asset",
        entityId: current.id,
        requestId: request.id,
        before: {
          name: current.name,
          licence: current.licence,
          publicUse: current.publicUse,
          isActive: current.isActive,
        },
        after: request.body,
      });
      reply.header("cache-control", "no-store");
      return mapAdminAsset(updated, await assetUsage(db, updated.id));
    },
  );

  app.post(
    "/assets/import-url",
    {
      config: { rateLimit: { max: 10, timeWindow: "1 minute" } },
      schema: {
        tags: ["admin-assets"],
        summary: "Advanced: import a public URL into our storage with SSRF protection",
        body: uploadMetadataSchema.extend({ url: z.string().url().max(2000) }),
        response: { 201: adminAssetSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      if (!env.ASSET_URL_IMPORT_ENABLED) {
        throw new HttpError(404, "URL import is disabled.");
      }
      const db = requireDatabase(app);
      assertSameOrigin(request);
      const session = await resolvePrivilegedSession(request, db);
      const maxBytes =
        request.body.kind === "cover_image" ? env.ASSET_MAX_PHOTO_BYTES : env.ASSET_MAX_PHOTO_BYTES;
      const remote = await fetchRemoteAsset(new URL(request.body.url), maxBytes);
      const mimeType = declaredMimeFromFilename(
        new URL(request.body.url).pathname.split("/").pop() ?? "asset",
        remote.mimeType,
      );
      const validation = validateAssetUpload(
        {
          filename: new URL(request.body.url).pathname.split("/").pop() ?? "asset",
          mimeType,
          sizeBytes: remote.bytes.byteLength,
        },
        assetUploadLimits(),
      );
      if (validation) throw new HttpError(400, validation);
      const storage = requireStorage();
      const [asset] = await db
        .insert(templateAssets)
        .values({
          name: request.body.name,
          kind: request.body.kind,
          url: "",
          mimeType,
          sizeBytes: remote.bytes.byteLength,
          licence: request.body.licence,
          licenceUrl: request.body.licenceUrl ?? null,
          attribution: request.body.attribution ?? null,
          source: request.body.source ?? request.body.licenceType ?? request.body.url,
          tags: cleanTags(request.body.tags),
          publicUse: request.body.publicUse,
          originalFilename: sanitiseFilename(
            new URL(request.body.url).pathname.split("/").pop() ?? "asset",
          ),
          processingState: "processing",
          currentVersion: 1,
          metadata: { ...request.body.metadata, importedFrom: request.body.url },
          createdBy: session.userId,
        })
        .returning();
      if (!asset) throw new HttpError(500, "Could not create the asset.");
      const key = uploadKey(asset.id, 1, mimeType);
      try {
        await storage.putObject({
          bucket: bucketForOriginals(),
          key,
          body: remote.bytes,
          mimeType,
          metadata: { assetId: asset.id, version: "1", imported: "true" },
        });
        await db.insert(templateAssetVersions).values({
          assetId: asset.id,
          version: 1,
          originalFilename: sanitiseFilename(
            new URL(request.body.url).pathname.split("/").pop() ?? "asset",
          ),
          bucket: bucketForOriginals(),
          objectKey: key,
          mimeType,
          sizeBytes: remote.bytes.byteLength,
          createdBy: session.userId,
        });
      } catch (error) {
        await db.delete(templateAssets).where(eq(templateAssets.id, asset.id));
        throw error;
      }
      await enqueueTemplateAssetProcessing({ assetId: asset.id, version: 1 });
      await writeAudit(db, {
        actorUserId: session.userId,
        action: "template.asset.import_url",
        entityType: "template_asset",
        entityId: asset.id,
        requestId: request.id,
        after: { name: asset.name, url: request.body.url, licence: asset.licence },
      });
      reply.header("cache-control", "no-store");
      reply.code(201);
      return mapAdminAsset(asset, { count: 0, published: [], templates: [] });
    },
  );

  app.delete(
    "/assets/:id",
    {
      schema: {
        tags: ["admin-assets"],
        summary: "Delete or archive an asset after checking template usage",
        params: z.object({ id: z.uuid() }),
        querystring: z.object({ override: z.coerce.boolean().default(false) }),
        response: {
          200: z.object({
            archived: z.boolean(),
            deleted: z.boolean(),
            usage: usageSchema,
          }),
          ...problemResponses,
        },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const admin = await requireAdminMutation(request, db);
      const [asset] = await db
        .select()
        .from(templateAssets)
        .where(eq(templateAssets.id, request.params.id))
        .limit(1);
      if (!asset) throw new HttpError(404, "Asset not found.");
      const usage = await assetUsage(db, asset.id);
      if (usage.published.length > 0) {
        if (!request.query.override) {
          const names = usage.published.map((entry) => entry.name).join(", ");
          throw new HttpError(
            409,
            `This asset is used by published template${usage.published.length === 1 ? "" : "s"}: ${names}. Archive it or override explicitly.`,
          );
        }
        await db
          .update(templateAssets)
          .set({ isActive: false, updatedAt: new Date() })
          .where(eq(templateAssets.id, asset.id));
        await writeAudit(db, {
          actorUserId: admin.userId,
          action: "template.asset.override_archive",
          entityType: "template_asset",
          entityId: asset.id,
          requestId: request.id,
          metadata: { usage: usage.published.map((entry) => entry.slug) },
        });
        reply.header("cache-control", "no-store");
        return { archived: true, deleted: false, usage };
      }

      await db.transaction(async (tx) => {
        if (usage.count > 0) {
          const rows = await tx
            .select({
              id: templates.id,
              assetIds: templates.assetIds,
              coverAssetId: templates.coverAssetId,
              galleryAssets: templates.galleryAssets,
            })
            .from(templates)
            .where(
              inArray(
                templates.id,
                usage.templates.map((entry) => entry.id),
              ),
            );
          for (const row of rows) {
            await tx
              .update(templates)
              .set({
                assetIds: Array.isArray(row.assetIds)
                  ? row.assetIds.filter((entry) => entry !== asset.id)
                  : [],
                ...(row.coverAssetId === asset.id ? { coverAssetId: null } : {}),
                galleryAssets: Array.isArray(row.galleryAssets)
                  ? row.galleryAssets.filter(
                      (entry) =>
                        !(
                          entry &&
                          typeof entry === "object" &&
                          (entry as { assetId?: unknown }).assetId === asset.id
                        ),
                    )
                  : [],
                updatedAt: new Date(),
              })
              .where(eq(templates.id, row.id));
          }

          const draftVersions = await tx
            .select({
              id: templateVersions.id,
              document: templateVersions.document,
            })
            .from(templateVersions)
            .where(
              and(
                inArray(
                  templateVersions.templateId,
                  rows.map((row) => row.id),
                ),
                eq(templateVersions.status, "draft"),
              ),
            );
          for (const version of draftVersions) {
            if (!documentAssetIds(version.document).includes(asset.id)) continue;
            const cleaned = cleanAssetFromDocument(version.document, asset.id);
            if (!cleaned.changed) continue;
            await tx
              .update(templateVersions)
              .set({ document: cleaned.document, updatedAt: new Date() })
              .where(eq(templateVersions.id, version.id));
          }
        }
        await tx.delete(templateAssets).where(eq(templateAssets.id, asset.id));
      });
      if (asset.storageKey) {
        const storage = requireStorage();
        await storage
          .deletePrefix(bucketForOriginals(), `template-assets/${asset.id}/`)
          .catch(() => undefined);
        await storage
          .deletePrefix(bucketForDerivatives(), `template-assets/${asset.id}/`)
          .catch(() => undefined);
      }
      await writeAudit(db, {
        actorUserId: admin.userId,
        action: "template.asset.delete",
        entityType: "template_asset",
        entityId: asset.id,
        requestId: request.id,
        before: { name: asset.name, licence: asset.licence, usage: usage.count },
      });
      reply.header("cache-control", "no-store");
      return { archived: false, deleted: true, usage };
    },
  );

  app.get(
    "/assets/:id/usage",
    {
      schema: {
        tags: ["admin-assets"],
        summary: "Templates using an asset",
        params: z.object({ id: z.uuid() }),
        response: { 200: usageSchema, ...problemResponses },
      },
    },
    async (request) => {
      const db = requireDatabase(app);
      await resolvePrivilegedSession(request, db);
      return assetUsage(db, request.params.id);
    },
  );
};

export type { AdminAssetView };
