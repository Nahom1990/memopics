import { getDatabase } from "@photobook/db";
import {
  CLEANUP_QUEUE,
  PHOTO_QUEUE,
  PROJECT_DUPLICATE_QUEUE,
  TEMPLATE_ASSET_QUEUE,
  type CleanupJobData,
  type PhotoJobData,
  type ProjectDuplicateJobData,
  type TemplateAssetJobData,
} from "@photobook/projects";
import { cleanFailedDuplication, processProjectDuplication } from "@photobook/project-duplication";
import {
  orders,
  projects,
  photos,
  siteSettings,
  templateAssetUploads,
  templateAssets,
  uploadSessions,
} from "@photobook/db/schema";
import { and, desc, eq, isNotNull, isNull, lt, ne } from "drizzle-orm";
import { Queue, Worker, type ConnectionOptions, type Job } from "bullmq";

import { workerEnv } from "./env";
import { processPhotoWithTimeout } from "./image-pipeline";
import { processTemplateAssetWithTimeout } from "./template-asset-pipeline";
import {
  derivativesBucket,
  originalsBucket,
  requireWorkerStorage,
  resolveWorkerStorage,
} from "./storage";

export interface WorkerLog {
  info: (context: object, message: string) => void;
  warn: (context: object, message: string) => void;
  error: (context: object, message: string) => void;
}

export interface RunningWorkers {
  close: () => Promise<void>;
}

function connection(): ConnectionOptions | null {
  if (!workerEnv.VALKEY_URL) return null;
  const url = new URL(workerEnv.VALKEY_URL);
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    ...(url.username ? { username: decodeURIComponent(url.username) } : {}),
    ...(url.password ? { password: decodeURIComponent(url.password) } : {}),
    ...(url.protocol === "rediss:" ? { tls: {} } : {}),
    maxRetriesPerRequest: 3,
  };
}

export async function projectPurgeAllowed(
  db: ReturnType<typeof getDatabase>["db"],
  projectId: string,
  now = new Date(),
): Promise<boolean> {
  const [order] = await db
    .select({
      id: orders.id,
      status: orders.status,
      completedAt: orders.completedAt,
      cancelledAt: orders.cancelledAt,
      updatedAt: orders.updatedAt,
    })
    .from(orders)
    .where(eq(orders.projectId, projectId))
    .orderBy(desc(orders.createdAt), desc(orders.id))
    .limit(1);
  if (!order) return true;
  if (order.status !== "completed" && order.status !== "cancelled") return false;
  const [setting] = await db
    .select({ value: siteSettings.value })
    .from(siteSettings)
    .where(eq(siteSettings.key, "orders"))
    .limit(1);
  const raw = (setting?.value ?? {}) as { orderRetentionDays?: unknown };
  const retentionDays =
    typeof raw.orderRetentionDays === "number" &&
    Number.isInteger(raw.orderRetentionDays) &&
    raw.orderRetentionDays >= 0
      ? raw.orderRetentionDays
      : 30;
  const closedAt = order.completedAt ?? order.cancelledAt ?? order.updatedAt;
  return now.getTime() >= closedAt.getTime() + retentionDays * 24 * 60 * 60 * 1000;
}

export async function purgeProject(
  projectId: string,
  options: {
    db?: ReturnType<typeof getDatabase>["db"];
    storage?: {
      deletePrefix(bucket: string, prefix: string): Promise<number>;
    };
    derivativesBucketName?: string;
    originalsBucketName?: string;
  } = {},
): Promise<boolean> {
  const db = options.db ?? getDatabase().db;
  if (!(await projectPurgeAllowed(db, projectId))) return false;
  const storage = options.storage ?? requireWorkerStorage();
  const derivativesName = options.derivativesBucketName ?? derivativesBucket();
  const originalsName = options.originalsBucketName ?? originalsBucket();
  await Promise.all([
    storage.deletePrefix(derivativesName, `derivatives/${projectId}/`),
    storage.deletePrefix(originalsName, `originals/${projectId}/`),
  ]);
  await db.delete(projects).where(eq(projects.id, projectId));
  return true;
}

export async function sweep(log: WorkerLog): Promise<void> {
  const db = getDatabase().db;
  const storage = resolveWorkerStorage();
  if (!storage) {
    log.warn({}, "cleanup sweep skipped because storage is not configured");
    return;
  }

  const reaperBefore = new Date(Date.now() - workerEnv.PHOTO_REAPER_MINUTES * 60 * 1000);
  const reaped = await db
    .update(photos)
    .set({
      state: "failed",
      failureReason: "Processing took too long. Your upload is safe; retry the photo in a moment.",
      updatedAt: new Date(),
    })
    .where(and(eq(photos.state, "processing"), lt(photos.processingStartedAt, reaperBefore)))
    .returning({ id: photos.id });
  if (reaped.length > 0) log.warn({ count: reaped.length }, "reaped stuck photo jobs");

  const reapedAssets = await db
    .update(templateAssets)
    .set({
      processingState: "failed",
      failureReason: "Asset processing took too long. Retry the upload in a moment.",
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(templateAssets.processingState, "processing"),
        lt(templateAssets.updatedAt, reaperBefore),
      ),
    )
    .returning({ id: templateAssets.id });
  if (reapedAssets.length > 0) log.warn({ count: reapedAssets.length }, "reaped stuck asset jobs");

  const expiredAssetUploads = await db
    .select()
    .from(templateAssetUploads)
    .where(
      and(
        ne(templateAssetUploads.state, "completed"),
        ne(templateAssetUploads.state, "aborted"),
        lt(templateAssetUploads.expiresAt, new Date()),
      ),
    );
  for (const upload of expiredAssetUploads) {
    await storage
      .abortMultipartUpload({
        bucket: upload.bucket,
        key: upload.objectKey,
        uploadId: upload.s3UploadId,
      })
      .catch(() => undefined);
    await db
      .update(templateAssetUploads)
      .set({ state: "expired", updatedAt: new Date() })
      .where(eq(templateAssetUploads.id, upload.id));
    await db
      .update(templateAssets)
      .set({
        processingState: "failed",
        failureReason: "This upload expired before it finished. Upload the file again.",
        updatedAt: new Date(),
      })
      .where(
        and(eq(templateAssets.id, upload.assetId), eq(templateAssets.processingState, "uploading")),
      );
  }

  const expiredUploads = await db
    .select({ session: uploadSessions, photoId: photos.id })
    .from(uploadSessions)
    .innerJoin(photos, eq(uploadSessions.photoId, photos.id))
    .where(
      and(
        ne(uploadSessions.state, "completed"),
        ne(uploadSessions.state, "aborted"),
        lt(uploadSessions.expiresAt, new Date()),
      ),
    );
  for (const row of expiredUploads) {
    await storage
      .abortMultipartUpload({
        bucket: row.session.bucket,
        key: row.session.objectKey,
        uploadId: row.session.s3UploadId,
      })
      .catch(() => undefined);
    await db.delete(photos).where(eq(photos.id, row.photoId));
  }

  const abandonedBefore = new Date(Date.now() - workerEnv.ABANDONED_UPLOAD_HOURS * 60 * 60 * 1000);
  const staleSessions = await db
    .select({ session: uploadSessions, photoId: photos.id })
    .from(uploadSessions)
    .innerJoin(photos, eq(uploadSessions.photoId, photos.id))
    .where(
      and(eq(uploadSessions.state, "initiated"), lt(uploadSessions.createdAt, abandonedBefore)),
    );
  for (const row of staleSessions) {
    await storage
      .abortMultipartUpload({
        bucket: row.session.bucket,
        key: row.session.objectKey,
        uploadId: row.session.s3UploadId,
      })
      .catch(() => undefined);
    await db.delete(photos).where(eq(photos.id, row.photoId));
  }

  const guestCutoff = new Date(Date.now() - workerEnv.GUEST_DRAFT_DAYS * 24 * 60 * 60 * 1000);
  const staleGuestDrafts = await db
    .select({ id: projects.id })
    .from(projects)
    .where(
      and(
        isNotNull(projects.guestSessionId),
        isNull(projects.deletedAt),
        lt(projects.createdAt, guestCutoff),
      ),
    );
  for (const project of staleGuestDrafts) {
    await purgeProject(project.id).catch((error: unknown) =>
      log.error({ err: error, projectId: project.id }, "failed to clean stale guest draft"),
    );
  }

  const deletedCutoff = new Date(Date.now() - 60 * 60 * 1000);
  const deletedProjects = await db
    .select({ id: projects.id })
    .from(projects)
    .where(and(isNotNull(projects.deletedAt), lt(projects.deletedAt, deletedCutoff)));
  for (const project of deletedProjects) {
    await purgeProject(project.id).catch((error: unknown) =>
      log.error({ err: error, projectId: project.id }, "failed to purge deleted project"),
    );
  }
}

export function startWorkers(log: WorkerLog): RunningWorkers | null {
  const options = connection();
  if (!options) {
    log.warn({}, "worker queue disabled because VALKEY_URL is not configured");
    return null;
  }
  if (!process.env.DATABASE_URL) {
    log.warn({}, "worker queue disabled because DATABASE_URL is not configured");
    return null;
  }

  const db = getDatabase().db;
  const photoWorker = new Worker<PhotoJobData>(
    PHOTO_QUEUE,
    async (job: Job<PhotoJobData>) => {
      const result = await processPhotoWithTimeout(job.data, { db });
      log.info({ photoId: job.data.photoId, state: result.state }, "photo processed");
      return result;
    },
    {
      connection: options,
      concurrency: workerEnv.WORKER_CONCURRENCY,
      lockDuration: workerEnv.IMAGE_TIMEOUT_MS + 30_000,
      maxStalledCount: 2,
    },
  );

  const dlq = new Queue("luma-photo-dlq", { connection: options });
  photoWorker.on("failed", (job, error) => {
    if (!job) return;
    log.error({ photoId: job.data.photoId, err: error }, "photo job failed");
    void dlq.add(
      "dead-photo",
      { ...job.data, failedReason: error.message },
      { removeOnComplete: { age: 30 * 24 * 3600 } },
    );
  });

  const assetWorker = new Worker<TemplateAssetJobData>(
    TEMPLATE_ASSET_QUEUE,
    async (job: Job<TemplateAssetJobData>) => {
      const result = await processTemplateAssetWithTimeout(job.data, { db });
      log.info(
        { assetId: job.data.assetId, version: job.data.version, state: result.state },
        "template asset processed",
      );
      return result;
    },
    {
      connection: options,
      concurrency: workerEnv.WORKER_CONCURRENCY,
      lockDuration: workerEnv.IMAGE_TIMEOUT_MS + 30_000,
      maxStalledCount: 2,
    },
  );
  const assetDlq = new Queue("luma-template-asset-dlq", { connection: options });
  assetWorker.on("failed", (job, error) => {
    if (!job) return;
    log.error({ assetId: job.data.assetId, err: error }, "template asset job failed");
    void assetDlq.add(
      "dead-template-asset",
      { ...job.data, failedReason: error.message },
      { removeOnComplete: { age: 30 * 24 * 3600 } },
    );
  });

  const duplicateWorker = new Worker<ProjectDuplicateJobData>(
    PROJECT_DUPLICATE_QUEUE,
    async (job: Job<ProjectDuplicateJobData>) => {
      const result = await processProjectDuplication({
        db,
        storage: requireWorkerStorage(),
        projectId: job.data.projectId,
        sourceProjectId: job.data.sourceProjectId,
        originalsBucket: originalsBucket(),
        derivativesBucket: derivativesBucket(),
        onProgress: async (progress, total) => {
          await db
            .update(projects)
            .set({ duplicateProgress: progress, duplicateTotal: total })
            .where(eq(projects.id, job.data.projectId));
        },
      });
      log.info(
        {
          projectId: job.data.projectId,
          photos: result.photos,
          copiedObjects: result.copiedObjects,
          reusedObjects: result.reusedObjects,
        },
        "project duplicated",
      );
      return result;
    },
    {
      connection: options,
      concurrency: 1,
      lockDuration: 10 * 60 * 1000,
      maxStalledCount: 2,
    },
  );
  duplicateWorker.on("failed", (job, error) => {
    if (!job) return;
    const attempts = job.opts.attempts ?? 1;
    log.error(
      { projectId: job.data.projectId, attempt: job.attemptsMade, err: error },
      "project duplication attempt failed",
    );
    if (job.attemptsMade >= attempts) {
      void cleanFailedDuplication({
        db,
        storage: requireWorkerStorage(),
        projectId: job.data.projectId,
        originalsBucket: originalsBucket(),
        derivativesBucket: derivativesBucket(),
        error: error.message,
      }).catch((cause: unknown) =>
        log.error(
          { err: cause, projectId: job.data.projectId },
          "failed to mark duplication failed",
        ),
      );
    }
  });

  const cleanupWorker = new Worker<CleanupJobData>(
    CLEANUP_QUEUE,
    async (job) => {
      if (job.name === "project-cleanup" && job.data.projectId) {
        await purgeProject(job.data.projectId);
      } else {
        await sweep(log);
      }
    },
    { connection: options, concurrency: 1 },
  );
  cleanupWorker.on("failed", (job, error) => {
    log.error({ jobId: job?.id, err: error }, "cleanup job failed");
  });

  const cleanupQueue = new Queue<CleanupJobData>(CLEANUP_QUEUE, { connection: options });
  void cleanupQueue.add(
    "sweep",
    { kind: "retention" },
    {
      jobId: "sweep-hourly",
      repeat: { every: 60 * 60 * 1000 },
      removeOnComplete: { age: 24 * 3600 },
      removeOnFail: { age: 7 * 24 * 3600 },
    },
  );

  // Run one sweep at boot so a crash before the first repeat does not leave
  // stale multipart uploads around.
  void cleanupQueue.add("sweep", { kind: "retention" }, { jobId: `sweep-boot-${Date.now()}` });

  return {
    close: async () => {
      await Promise.all([
        photoWorker.close(),
        assetWorker.close(),
        duplicateWorker.close(),
        cleanupWorker.close(),
        dlq.close(),
        assetDlq.close(),
        cleanupQueue.close(),
      ]);
    },
  };
}
