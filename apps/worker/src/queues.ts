import { getDatabase } from "@photobook/db";
import {
  CLEANUP_QUEUE,
  PHOTO_QUEUE,
  type CleanupJobData,
  type PhotoJobData,
} from "@photobook/projects";
import { projects, photos, uploadSessions } from "@photobook/db/schema";
import { and, eq, isNotNull, isNull, lt, ne } from "drizzle-orm";
import { Queue, Worker, type ConnectionOptions, type Job } from "bullmq";

import { workerEnv } from "./env";
import { processPhotoWithTimeout } from "./image-pipeline";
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

async function purgeProject(projectId: string): Promise<void> {
  const storage = requireWorkerStorage();
  const db = getDatabase().db;
  await Promise.all([
    storage.deletePrefix(derivativesBucket(), `derivatives/${projectId}/`),
    storage.deletePrefix(originalsBucket(), `originals/${projectId}/`),
  ]);
  await db.delete(projects).where(eq(projects.id, projectId));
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
        cleanupWorker.close(),
        dlq.close(),
        cleanupQueue.close(),
      ]);
    },
  };
}
