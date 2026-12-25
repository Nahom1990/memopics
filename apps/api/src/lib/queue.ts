import {
  CLEANUP_QUEUE,
  PHOTO_QUEUE,
  PROJECT_DUPLICATE_QUEUE,
  TEMPLATE_ASSET_QUEUE,
  type PhotoJobData,
  type ProjectDuplicateJobData,
  type TemplateAssetJobData,
} from "@photobook/projects";
import { Queue, type ConnectionOptions } from "bullmq";

import { env } from "../env";

let photoQueue: Queue<PhotoJobData> | null | undefined;
let templateAssetQueue: Queue<TemplateAssetJobData> | null | undefined;
let cleanupQueue: Queue | null | undefined;
let duplicateQueue: Queue<ProjectDuplicateJobData> | null | undefined;

function connection(): ConnectionOptions | null {
  if (!env.VALKEY_URL) return null;
  const url = new URL(env.VALKEY_URL);
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    ...(url.username ? { username: decodeURIComponent(url.username) } : {}),
    ...(url.password ? { password: decodeURIComponent(url.password) } : {}),
    ...(url.protocol === "rediss:" ? { tls: {} } : {}),
    maxRetriesPerRequest: 2,
  };
}

function queueOptions(): { connection: ConnectionOptions } | null {
  const value = connection();
  return value ? { connection: value } : null;
}

export function resolvePhotoQueue(): Queue<PhotoJobData> | null {
  if (photoQueue !== undefined) return photoQueue;
  const options = queueOptions();
  photoQueue = options ? new Queue<PhotoJobData>(PHOTO_QUEUE, options) : null;
  return photoQueue;
}

export function resolveTemplateAssetQueue(): Queue<TemplateAssetJobData> | null {
  if (templateAssetQueue !== undefined) return templateAssetQueue;
  const options = queueOptions();
  templateAssetQueue = options
    ? new Queue<TemplateAssetJobData>(TEMPLATE_ASSET_QUEUE, options)
    : null;
  return templateAssetQueue;
}

export function resolveCleanupQueue(): Queue | null {
  if (cleanupQueue !== undefined) return cleanupQueue;
  const options = queueOptions();
  cleanupQueue = options ? new Queue(CLEANUP_QUEUE, options) : null;
  return cleanupQueue;
}

export async function enqueuePhotoProcessing(data: PhotoJobData): Promise<boolean> {
  const queue = resolvePhotoQueue();
  if (!queue) return false;
  await queue.add("process-photo", data, {
    jobId: `photo-${data.photoId}`,
    attempts: 4,
    backoff: { type: "exponential", delay: 2_000 },
    removeOnComplete: { age: 24 * 3600, count: 5_000 },
    removeOnFail: { age: 30 * 24 * 3600 },
  });
  return true;
}

export async function enqueueTemplateAssetProcessing(data: TemplateAssetJobData): Promise<boolean> {
  const queue = resolveTemplateAssetQueue();
  if (!queue) return false;
  await queue.add("process-template-asset", data, {
    jobId: `template-asset-${data.assetId}-v${data.version}`,
    attempts: 4,
    backoff: { type: "exponential", delay: 2_000 },
    removeOnComplete: { age: 24 * 3600, count: 5_000 },
    removeOnFail: { age: 30 * 24 * 3600 },
  });
  return true;
}

export function resolveDuplicateQueue(): Queue<ProjectDuplicateJobData> | null {
  if (duplicateQueue !== undefined) return duplicateQueue;
  const options = queueOptions();
  duplicateQueue = options
    ? new Queue<ProjectDuplicateJobData>(PROJECT_DUPLICATE_QUEUE, options)
    : null;
  return duplicateQueue;
}

export async function enqueueProjectDuplication(data: ProjectDuplicateJobData): Promise<boolean> {
  const queue = resolveDuplicateQueue();
  if (!queue) return false;
  await queue.add("duplicate-project", data, {
    jobId: `duplicate-${data.projectId}-${Date.now()}`,
    attempts: 4,
    backoff: { type: "exponential", delay: 2_000 },
    removeOnComplete: { age: 24 * 3600, count: 5_000 },
    removeOnFail: { age: 30 * 24 * 3600 },
  });
  return true;
}

export async function enqueueProjectCleanup(projectId: string): Promise<boolean> {
  const queue = resolveCleanupQueue();
  if (!queue) return false;
  await queue.add(
    "project-cleanup",
    { kind: "project", projectId },
    {
      jobId: `cleanup-${projectId}`,
      attempts: 5,
      backoff: { type: "exponential", delay: 5_000 },
      removeOnComplete: { age: 24 * 3600, count: 5_000 },
      removeOnFail: { age: 30 * 24 * 3600 },
    },
  );
  return true;
}

export async function closeQueues(): Promise<void> {
  await Promise.all([
    photoQueue ? photoQueue.close() : Promise.resolve(),
    templateAssetQueue ? templateAssetQueue.close() : Promise.resolve(),
    cleanupQueue ? cleanupQueue.close() : Promise.resolve(),
    duplicateQueue ? duplicateQueue.close() : Promise.resolve(),
  ]);
  duplicateQueue = undefined;
  photoQueue = undefined;
  templateAssetQueue = undefined;
  cleanupQueue = undefined;
}
