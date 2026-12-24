import {
  getProductRules,
  extensionForMime,
  planUploadParts,
  validateFileForUpload,
} from "@photobook/projects";
import { resolveApiSession } from "@photobook/auth";
import {
  photos,
  projects,
  uploadSessions,
  type Photo,
  type UploadSession,
} from "@photobook/db/schema";
import { and, asc, count, eq } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { randomUUID } from "node:crypto";
import { z } from "zod";

import { env } from "../env";
import { HttpError, requireDatabase } from "../lib/http";
import { withIdempotency } from "../lib/idempotency";
import {
  assertLoadedProjectEditable,
  assertStorageQuota,
  loadProject,
  ownerForSession,
  photoSummary,
  requireProjectAccess,
  sanitiseFilename,
} from "../lib/project-service";
import { enqueuePhotoProcessing } from "../lib/queue";
import { bucketForDerivatives, bucketForOriginals, requireStorage } from "../lib/storage";
import {
  completeUploadSchema,
  photoParamsSchema,
  photosResponseSchema,
  problemResponses,
  projectParamsSchema,
  retryPhotoResponseSchema,
  signPartsRequestSchema,
  signPartsResponseSchema,
  uploadCompleteResponseSchema,
  uploadInitResponseSchema,
  uploadInitSchema,
  uploadParamsSchema,
  uploadSessionListSchema,
} from "../schemas";
import { originalKey } from "@photobook/storage";

async function loadSession(
  app: Parameters<FastifyPluginAsyncZod>[0],
  sessionId: string,
  projectId: string,
): Promise<{ session: UploadSession; photo: Photo }> {
  const db = requireDatabase(app);
  const [row] = await db
    .select({ session: uploadSessions, photo: photos })
    .from(uploadSessions)
    .innerJoin(photos, eq(uploadSessions.photoId, photos.id))
    .where(and(eq(uploadSessions.id, sessionId), eq(uploadSessions.projectId, projectId)))
    .limit(1);
  if (!row) throw new HttpError(404, "Upload not found.");
  return row;
}

async function requireProjectSession(
  app: Parameters<FastifyPluginAsyncZod>[0],
  cookie: string | undefined,
  projectId: string,
) {
  const db = requireDatabase(app);
  const session = await resolveApiSession(db, cookie);
  const row = await loadProject(db, projectId);
  requireProjectAccess(row, session);
  assertLoadedProjectEditable(row);
  return { db, session, row };
}

function signParts(session: UploadSession, partNumbers: number[]) {
  const plans = planUploadParts(
    session.declaredSizeBytes,
    session.partSizeBytes,
    getProductRules().upload.maxPartCount,
  );
  const byNumber = new Map(plans.map((plan) => [plan.partNumber, plan]));
  return Promise.all(
    partNumbers.map(async (partNumber) => {
      const plan = byNumber.get(partNumber);
      if (!plan) throw new HttpError(400, `Part ${partNumber} is outside this upload.`);
      return {
        partNumber,
        sizeBytes: plan.sizeBytes,
        url: await requireStorage().signPart({
          bucket: session.bucket,
          key: session.objectKey,
          uploadId: session.s3UploadId,
          partNumber,
          sizeBytes: plan.sizeBytes,
          expiresInSeconds: env.UPLOAD_URL_EXPIRY_SECONDS,
        }),
      };
    }),
  );
}

export const uploadRoutes: FastifyPluginAsyncZod = async (app) => {
  app.post(
    "/projects/:id/uploads",
    {
      config: { rateLimit: { max: 60, timeWindow: "1 minute" } },
      schema: {
        tags: ["uploads"],
        summary: "Initialise a direct-to-storage multipart upload",
        params: projectParamsSchema,
        body: uploadInitSchema,
        response: { 201: uploadInitResponseSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const session = await resolveApiSession(db, request.headers.cookie);
      ownerForSession(session);
      const row = await loadProject(db, request.params.id);
      requireProjectAccess(row, session);
      assertLoadedProjectEditable(row);
      const owner = {
        userId: row.project.userId,
        guestSessionId: row.project.guestSessionId,
      };
      const storage = requireStorage();

      const body = request.body;
      const mime = body.mimeType.toLowerCase();
      const counts = await db
        .select({ total: count() })
        .from(photos)
        .where(eq(photos.projectId, request.params.id));
      const current = Number(counts[0]?.total ?? 0);
      const validation = validateFileForUpload({
        sizeBytes: body.sizeBytes,
        mimeType: mime,
        currentPhotoCount: current,
      });
      if (validation) throw new HttpError(400, validation);
      await assertStorageQuota(db, owner, body.sizeBytes, env.PROJECT_MAX_STORAGE_BYTES);

      const payload = await withIdempotency(
        request,
        reply,
        db,
        `upload-init:${request.params.id}`,
        async () => {
          const extension = extensionForMime(mime);
          const [inserted] = await db
            .insert(photos)
            .values({
              projectId: request.params.id,
              originalBucket: bucketForOriginals(),
              originalKey: `pending/${randomUUID()}`,
              originalFilename: sanitiseFilename(body.filename),
              originalSizeBytes: body.sizeBytes,
              declaredMimeType: mime,
              state: "uploading",
            })
            .returning();
          if (!inserted) throw new HttpError(500, "Failed to allocate the photo.");

          const key = originalKey(request.params.id, inserted.id, extension);
          await db
            .update(photos)
            .set({ originalKey: key, updatedAt: new Date() })
            .where(eq(photos.id, inserted.id));

          try {
            const created = await storage.createMultipartUpload({
              bucket: bucketForOriginals(),
              key,
              mimeType: mime,
              metadata: {
                projectId: request.params.id,
                photoId: inserted.id,
                originalFilename: sanitiseFilename(body.filename),
              },
            });
            const plans = planUploadParts(
              body.sizeBytes,
              getProductRules().upload.partSizeBytes,
              getProductRules().upload.maxPartCount,
            );
            const expiresAt = new Date(Date.now() + env.UPLOAD_SESSION_TTL_HOURS * 60 * 60 * 1000);
            const [upload] = await db
              .insert(uploadSessions)
              .values({
                projectId: request.params.id,
                photoId: inserted.id,
                s3UploadId: created.uploadId,
                bucket: bucketForOriginals(),
                objectKey: key,
                partSizeBytes: getProductRules().upload.partSizeBytes,
                totalParts: plans.length,
                declaredSizeBytes: body.sizeBytes,
                declaredMimeType: mime,
                expiresAt,
              })
              .returning();
            if (!upload) throw new HttpError(500, "Failed to create the upload session.");

            const parts = await signParts(
              upload,
              plans.map((plan) => plan.partNumber),
            );
            const response = {
              uploadId: upload.id,
              photoId: inserted.id,
              key,
              partSizeBytes: upload.partSizeBytes,
              totalParts: upload.totalParts,
              expiresAt: upload.expiresAt.toISOString(),
              parts,
            };
            return { status: 201, body: response };
          } catch (error) {
            await db.delete(photos).where(eq(photos.id, inserted.id));
            throw error;
          }
        },
      );

      if (!payload) return reply;
      return reply.status(201).send(payload);
    },
  );

  app.get(
    "/projects/:id/uploads",
    {
      schema: {
        tags: ["uploads"],
        summary: "List incomplete uploads for refresh recovery",
        params: projectParamsSchema,
        response: { 200: uploadSessionListSchema, ...problemResponses },
      },
    },
    async (request) => {
      const { db } = await requireProjectSession(app, request.headers.cookie, request.params.id);
      const rows = await db
        .select({ session: uploadSessions, photo: photos })
        .from(uploadSessions)
        .innerJoin(photos, eq(uploadSessions.photoId, photos.id))
        .where(and(eq(uploadSessions.projectId, request.params.id), eq(photos.state, "uploading")))
        .orderBy(asc(uploadSessions.createdAt));

      const storage = requireStorage();
      const items = await Promise.all(
        rows.map(async ({ session, photo }) => {
          let uploadedParts: number[] = [];
          try {
            uploadedParts = (
              await storage.listParts({
                bucket: session.bucket,
                key: session.objectKey,
                uploadId: session.s3UploadId,
              })
            ).map((part) => part.partNumber);
          } catch {
            uploadedParts = [];
          }
          return {
            uploadId: session.id,
            photoId: photo.id,
            filename: photo.originalFilename,
            sizeBytes: session.declaredSizeBytes,
            partSizeBytes: session.partSizeBytes,
            totalParts: session.totalParts,
            expiresAt: session.expiresAt.toISOString(),
            uploadedParts,
          };
        }),
      );
      return { items };
    },
  );

  app.post(
    "/projects/:id/uploads/:uploadId/parts",
    {
      config: { rateLimit: { max: 120, timeWindow: "1 minute" } },
      schema: {
        tags: ["uploads"],
        summary: "Sign specific multipart part URLs for resume",
        params: uploadParamsSchema,
        body: signPartsRequestSchema,
        response: { 200: signPartsResponseSchema, ...problemResponses },
      },
    },
    async (request) => {
      await requireProjectSession(app, request.headers.cookie, request.params.id);
      const { session } = await loadSession(app, request.params.uploadId, request.params.id);
      if (session.state === "completed" || session.state === "aborted") {
        throw new HttpError(409, "This upload is no longer active.");
      }
      const storage = requireStorage();
      const uploaded = await storage
        .listParts({
          bucket: session.bucket,
          key: session.objectKey,
          uploadId: session.s3UploadId,
        })
        .catch(() => []);
      const parts = await signParts(session, request.body.partNumbers);
      return { parts, uploadedParts: uploaded.map((part) => part.partNumber) };
    },
  );

  app.post(
    "/projects/:id/uploads/:uploadId/complete",
    {
      config: { rateLimit: { max: 60, timeWindow: "1 minute" } },
      schema: {
        tags: ["uploads"],
        summary: "Complete a multipart upload and queue image processing",
        params: uploadParamsSchema,
        body: completeUploadSchema,
        response: { 200: uploadCompleteResponseSchema, ...problemResponses },
      },
    },
    async (request) => {
      const { db } = await requireProjectSession(app, request.headers.cookie, request.params.id);
      const { session, photo } = await loadSession(app, request.params.uploadId, request.params.id);
      if (session.state === "completed" && photo.state !== "uploading") {
        return { photo: await photoSummary(db, photo) };
      }
      if (session.state === "aborted") throw new HttpError(409, "This upload was aborted.");
      const storage = requireStorage();

      try {
        const storedParts = await storage.listParts({
          bucket: session.bucket,
          key: session.objectKey,
          uploadId: session.s3UploadId,
        });
        if (storedParts.length !== session.totalParts) {
          throw new HttpError(
            400,
            "The upload is incomplete. Re-open the upload and retry the missing parts.",
          );
        }
        await storage.completeMultipartUpload({
          bucket: session.bucket,
          key: session.objectKey,
          uploadId: session.s3UploadId,
          parts: storedParts.map((part) => ({
            partNumber: part.partNumber,
            etag: part.etag,
          })),
        });
        const head = await storage.headObject({ bucket: session.bucket, key: session.objectKey });
        if (head.sizeBytes !== session.declaredSizeBytes) {
          throw new HttpError(
            400,
            "The uploaded file size does not match what was declared. Remove it and try again.",
          );
        }
      } catch (error) {
        if (error instanceof HttpError) throw error;
        throw new HttpError(
          400,
          "The upload is incomplete. Re-open the upload and retry the missing parts.",
        );
      }

      const [updatedPhoto] = await db
        .update(photos)
        .set({ state: "processing", processingStartedAt: new Date(), updatedAt: new Date() })
        .where(eq(photos.id, photo.id))
        .returning();
      await db
        .update(uploadSessions)
        .set({ state: "completed", updatedAt: new Date() })
        .where(eq(uploadSessions.id, session.id));
      await db
        .update(projects)
        .set({ lastEditedAt: new Date(), updatedAt: new Date() })
        .where(eq(projects.id, request.params.id));

      const queued = await enqueuePhotoProcessing({
        photoId: photo.id,
        projectId: request.params.id,
      }).catch(() => false);

      let finalPhoto = updatedPhoto ?? photo;
      if (!queued) {
        const [failed] = await db
          .update(photos)
          .set({
            state: "failed",
            failureReason:
              "Processing is temporarily unavailable. Your upload is safe; retry in a moment.",
            updatedAt: new Date(),
          })
          .where(eq(photos.id, photo.id))
          .returning();
        finalPhoto = failed ?? finalPhoto;
      }

      return { photo: await photoSummary(db, finalPhoto) };
    },
  );

  app.post(
    "/projects/:id/uploads/:uploadId/abort",
    {
      schema: {
        tags: ["uploads"],
        summary: "Abort a multipart upload and remove its photo",
        params: uploadParamsSchema,
        response: { 204: z.null(), ...problemResponses },
      },
    },
    async (request, reply) => {
      const { db } = await requireProjectSession(app, request.headers.cookie, request.params.id);
      const { session, photo } = await loadSession(app, request.params.uploadId, request.params.id);
      const storage = requireStorage();
      await storage
        .abortMultipartUpload({
          bucket: session.bucket,
          key: session.objectKey,
          uploadId: session.s3UploadId,
        })
        .catch(() => undefined);
      await db.delete(photos).where(eq(photos.id, photo.id));
      reply.status(204);
    },
  );

  app.get(
    "/projects/:id/photos",
    {
      schema: {
        tags: ["uploads"],
        summary: "List project photos and processing states",
        params: projectParamsSchema,
        response: { 200: photosResponseSchema, ...problemResponses },
      },
    },
    async (request) => {
      const { db } = await requireProjectSession(app, request.headers.cookie, request.params.id);
      const rows = await db
        .select()
        .from(photos)
        .where(eq(photos.projectId, request.params.id))
        .orderBy(asc(photos.createdAt));
      return { items: await Promise.all(rows.map((photo) => photoSummary(db, photo))) };
    },
  );

  app.delete(
    "/photos/:id",
    {
      schema: {
        tags: ["uploads"],
        summary: "Remove a photo and its derivatives",
        params: photoParamsSchema,
        response: { 204: z.null(), ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const [row] = await db
        .select({ photo: photos, projectId: photos.projectId })
        .from(photos)
        .where(eq(photos.id, request.params.id))
        .limit(1);
      if (!row) throw new HttpError(404, "Photo not found.");
      const project = await loadProject(db, row.projectId);
      const session = await resolveApiSession(db, request.headers.cookie);
      requireProjectAccess(project, session);
      assertLoadedProjectEditable(project);

      const [upload] = await db
        .select()
        .from(uploadSessions)
        .where(eq(uploadSessions.photoId, row.photo.id))
        .limit(1);
      const storage = requireStorage();
      if (upload && upload.state !== "completed" && upload.state !== "aborted") {
        await storage
          .abortMultipartUpload({
            bucket: upload.bucket,
            key: upload.objectKey,
            uploadId: upload.s3UploadId,
          })
          .catch(() => undefined);
      }
      await Promise.all([
        storage
          .deleteObject(row.photo.originalBucket, row.photo.originalKey)
          .catch(() => undefined),
        storage.deletePrefix(
          bucketForDerivatives(),
          `derivatives/${row.projectId}/${row.photo.id}/`,
        ),
      ]);
      await db.delete(photos).where(eq(photos.id, row.photo.id));
      reply.status(204);
    },
  );

  app.post(
    "/photos/:id/retry",
    {
      config: { rateLimit: { max: 30, timeWindow: "1 minute" } },
      schema: {
        tags: ["uploads"],
        summary: "Retry image processing for a failed photo",
        params: photoParamsSchema,
        response: { 200: retryPhotoResponseSchema, ...problemResponses },
      },
    },
    async (request) => {
      const db = requireDatabase(app);
      const [photo] = await db
        .select()
        .from(photos)
        .where(eq(photos.id, request.params.id))
        .limit(1);
      if (!photo) throw new HttpError(404, "Photo not found.");
      const project = await loadProject(db, photo.projectId);
      const session = await resolveApiSession(db, request.headers.cookie);
      requireProjectAccess(project, session);
      assertLoadedProjectEditable(project);
      if (photo.state !== "failed") throw new HttpError(409, "Only failed photos can be retried.");

      const [updated] = await db
        .update(photos)
        .set({
          state: "processing",
          failureReason: null,
          warnings: [],
          processingStartedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(photos.id, photo.id))
        .returning();
      const queued = await enqueuePhotoProcessing({
        photoId: photo.id,
        projectId: photo.projectId,
      }).catch(() => false);
      if (!queued) {
        await db
          .update(photos)
          .set({
            state: "failed",
            failureReason: "Processing is temporarily unavailable. Retry in a moment.",
            updatedAt: new Date(),
          })
          .where(eq(photos.id, photo.id));
        throw new HttpError(503, "Processing is temporarily unavailable. Retry in a moment.");
      }
      return { photo: await photoSummary(db, updated ?? photo) };
    },
  );
};
