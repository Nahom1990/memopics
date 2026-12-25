import { createHash } from "node:crypto";
import { asc, eq } from "drizzle-orm";

import type { Database } from "@photobook/db";
import {
  documents,
  documentVersions,
  photoDerivatives,
  photos,
  projects,
} from "@photobook/db/schema";

export interface DuplicationStorage {
  getObject(input: { bucket: string; key: string }): Promise<Uint8Array>;
  putObject(input: {
    bucket: string;
    key: string;
    body: Uint8Array;
    mimeType: string;
  }): Promise<void>;
  headObject(input: {
    bucket: string;
    key: string;
  }): Promise<{ sizeBytes: number; mimeType: string | null }>;
  deletePrefix(bucket: string, prefix: string): Promise<number>;
}

function deterministicPhotoId(projectId: string, sourcePhotoId: string): string {
  const hex = createHash("sha256").update(`duplicate:${projectId}:${sourcePhotoId}`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function extensionFor(photo: { originalKey: string; declaredMimeType: string }): string {
  const match = /\.([a-zA-Z0-9]{1,8})$/.exec(photo.originalKey);
  if (match?.[1]) return match[1].toLowerCase();
  const mime = photo.declaredMimeType.toLowerCase();
  if (mime === "image/jpeg") return "jpg";
  if (mime === "image/png") return "png";
  if (mime === "image/webp") return "webp";
  if (mime === "image/heic" || mime === "image/heif") return "heic";
  return "bin";
}

function remapDocument(value: unknown, map: Map<string, string>): unknown {
  if (typeof value === "string") return map.get(value) ?? value;
  if (Array.isArray(value)) return value.map((item) => remapDocument(item, map));
  if (value && typeof value === "object") {
    const output: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      output[key] =
        key === "photoId" && typeof child === "string"
          ? (map.get(child) ?? child)
          : remapDocument(child, map);
    }
    return output;
  }
  return value;
}

export interface ProjectDuplicationResult {
  projectId: string;
  copiedObjects: number;
  reusedObjects: number;
  photos: number;
}

export async function processProjectDuplication(input: {
  db: Database;
  storage: DuplicationStorage;
  projectId: string;
  sourceProjectId: string;
  originalsBucket: string;
  derivativesBucket: string;
  onProgress?: (progress: number, total: number) => Promise<void> | void;
}): Promise<ProjectDuplicationResult> {
  const { db, storage, projectId, sourceProjectId, originalsBucket, derivativesBucket } = input;
  const [target] = await db.select().from(projects).where(eq(projects.id, projectId)).limit(1);
  if (!target) throw new Error("Duplicate project not found.");
  if (target.deletedAt) {
    await storage.deletePrefix(derivativesBucket, `derivatives/${projectId}/`);
    await storage.deletePrefix(originalsBucket, `originals/${projectId}/`);
    return { projectId, copiedObjects: 0, reusedObjects: 0, photos: 0 };
  }
  const [source] = await db
    .select()
    .from(projects)
    .where(eq(projects.id, sourceProjectId))
    .limit(1);
  if (!source) throw new Error("Source project not found.");

  const sourcePhotos = await db
    .select()
    .from(photos)
    .where(eq(photos.projectId, sourceProjectId))
    .orderBy(asc(photos.createdAt), asc(photos.id));
  const sourceDerivatives = await db
    .select()
    .from(photoDerivatives)
    .innerJoin(photos, eq(photoDerivatives.photoId, photos.id))
    .where(eq(photos.projectId, sourceProjectId));
  const [targetDocumentRow] = await db
    .select()
    .from(documents)
    .where(eq(documents.projectId, projectId))
    .limit(1);
  const existingTargetPhotos = await db
    .select()
    .from(photos)
    .where(eq(photos.projectId, projectId));
  const existingTargetDerivatives = await db
    .select()
    .from(photoDerivatives)
    .innerJoin(photos, eq(photoDerivatives.photoId, photos.id))
    .where(eq(photos.projectId, projectId));

  // Repair mode for duplicates created by the old shallow-copy route: map
  // existing target photos to source photos by their shared derivative key.
  const repairMap = new Map<string, string>();
  if (existingTargetPhotos.length > 0) {
    for (const sourcePhoto of sourcePhotos) {
      const sourceKeys = new Set(
        sourceDerivatives
          .filter((row) => row.photos.id === sourcePhoto.id)
          .map((row) => row.photo_derivatives.objectKey),
      );
      const match = existingTargetPhotos.find((targetPhoto) =>
        existingTargetDerivatives.some(
          (row) =>
            row.photos.id === targetPhoto.id && sourceKeys.has(row.photo_derivatives.objectKey),
        ),
      );
      if (match) repairMap.set(sourcePhoto.id, match.id);
    }
    if (repairMap.size !== sourcePhotos.length) {
      throw new Error("Existing duplicate photos could not be matched to the source.");
    }
  }

  const plan = sourcePhotos.map((photo) => {
    const targetPhotoId = repairMap.get(photo.id) ?? deterministicPhotoId(projectId, photo.id);
    const originalExtension = extensionFor(photo);
    const originalKey = `originals/${projectId}/${targetPhotoId}.${originalExtension}`;
    const derivatives = sourceDerivatives
      .filter((row) => row.photos.id === photo.id)
      .map((row) => ({
        source: row.photo_derivatives,
        targetKey: `derivatives/${projectId}/${targetPhotoId}/${row.photo_derivatives.kind}.webp`,
      }));
    return { photo, targetPhotoId, originalKey, derivatives };
  });

  let total = 0;
  for (const item of plan) total += 1 + item.derivatives.length;
  let completed = 0;
  let copied = 0;
  let reused = 0;
  const report = async () => {
    if (input.onProgress) await input.onProgress(completed, total);
    else {
      await db
        .update(projects)
        .set({ duplicateProgress: completed, duplicateTotal: total })
        .where(eq(projects.id, projectId));
    }
  };

  const copyOne = async (
    source: { bucket: string; key: string; mimeType: string },
    bucket: string,
    key: string,
  ) => {
    const sourceHead = await storage.headObject({ bucket: source.bucket, key: source.key });
    let exists = false;
    try {
      const head = await storage.headObject({ bucket, key });
      exists = head.sizeBytes === sourceHead.sizeBytes;
    } catch {
      exists = false;
    }
    if (exists) {
      reused += 1;
    } else {
      const bytes = await storage.getObject({ bucket: source.bucket, key: source.key });
      await storage.putObject({ bucket, key, body: bytes, mimeType: source.mimeType });
      copied += 1;
    }
    completed += 1;
    await report();
  };

  for (const item of plan) {
    await copyOne(
      {
        bucket: item.photo.originalBucket,
        key: item.photo.originalKey,
        mimeType: item.photo.detectedMimeType ?? item.photo.declaredMimeType,
      },
      originalsBucket,
      item.originalKey,
    );
    for (const derivative of item.derivatives) {
      await copyOne(
        {
          bucket: derivative.source.bucket,
          key: derivative.source.objectKey,
          mimeType: derivative.source.mimeType,
        },
        derivativesBucket,
        derivative.targetKey,
      );
    }
  }

  const [sourceDocument] = await db
    .select()
    .from(documents)
    .where(eq(documents.projectId, sourceProjectId))
    .limit(1);
  const targetPhotoIdMap = new Map(plan.map((item) => [item.photo.id, item.targetPhotoId]));

  await db.transaction(async (tx) => {
    const [locked] = await tx
      .select()
      .from(projects)
      .where(eq(projects.id, projectId))
      .limit(1)
      .for("update");
    if (!locked || locked.deletedAt) throw new Error("Duplicate project was removed.");
    if (locked.duplicateState === "ready" && !targetDocumentRow && !sourceDocument) {
      // no-op guard for empty projects
    }
    if (!repairMap.size) {
      await tx.delete(photos).where(eq(photos.projectId, projectId));
      await tx.delete(documents).where(eq(documents.projectId, projectId));
      for (const item of plan) {
        const original = item.photo;
        await tx.insert(photos).values({
          id: item.targetPhotoId,
          projectId,
          originalBucket: originalsBucket,
          originalKey: item.originalKey,
          originalFilename: original.originalFilename,
          originalSizeBytes: original.originalSizeBytes,
          declaredMimeType: original.declaredMimeType,
          detectedMimeType: original.detectedMimeType,
          state: original.state,
          width: original.width,
          height: original.height,
          capturedAt: original.capturedAt,
          cameraMake: original.cameraMake,
          cameraModel: original.cameraModel,
          lens: original.lens,
          exif: original.exif,
          perceptualHash: original.perceptualHash,
          blurScore: original.blurScore,
          exposure: original.exposure,
          dominantColors: original.dominantColors,
          dpi: original.dpi,
          warnings: original.warnings,
          failureReason: original.failureReason,
          faceBoxes: original.faceBoxes,
          processingStartedAt: original.processingStartedAt,
          processedAt: original.processedAt,
          createdAt: original.createdAt,
          updatedAt: original.updatedAt,
        });
        for (const derivative of item.derivatives) {
          await tx.insert(photoDerivatives).values({
            photoId: item.targetPhotoId,
            kind: derivative.source.kind,
            bucket: derivativesBucket,
            objectKey: derivative.targetKey,
            mimeType: derivative.source.mimeType,
            width: derivative.source.width,
            height: derivative.source.height,
            sizeBytes: derivative.source.sizeBytes,
          });
        }
      }
      if (sourceDocument) {
        const now = new Date();
        const remapped = remapDocument(sourceDocument.document, targetPhotoIdMap) as Record<
          string,
          unknown
        >;
        const withRevision = { ...remapped, revision: 1, updatedAt: now.toISOString() };
        const [inserted] = await tx
          .insert(documents)
          .values({ projectId, revision: 1, document: withRevision, updatedAt: now })
          .returning({ id: documents.id });
        await tx.insert(documentVersions).values({
          documentId: inserted!.id,
          revision: 1,
          document: withRevision,
          actorUserId: locked.userId,
          actorRole: null,
        });
      }
    } else {
      for (const item of plan) {
        const original = item.photo;
        await tx
          .update(photos)
          .set({
            originalBucket: originalsBucket,
            originalKey: item.originalKey,
            updatedAt: new Date(),
          })
          .where(eq(photos.id, item.targetPhotoId));
        await tx.delete(photoDerivatives).where(eq(photoDerivatives.photoId, item.targetPhotoId));
        for (const derivative of item.derivatives) {
          await tx.insert(photoDerivatives).values({
            photoId: item.targetPhotoId,
            kind: derivative.source.kind,
            bucket: derivativesBucket,
            objectKey: derivative.targetKey,
            mimeType: derivative.source.mimeType,
            width: derivative.source.width,
            height: derivative.source.height,
            sizeBytes: derivative.source.sizeBytes,
          });
        }
        void original;
      }
    }
    await tx
      .update(projects)
      .set({
        duplicateState: "ready",
        duplicateProgress: total,
        duplicateTotal: total,
        duplicateError: null,
        duplicateFinishedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(projects.id, projectId));
  });

  return { projectId, copiedObjects: copied, reusedObjects: reused, photos: plan.length };
}

export async function cleanFailedDuplication(input: {
  db: Database;
  storage: DuplicationStorage;
  projectId: string;
  originalsBucket: string;
  derivativesBucket: string;
  error: string;
}): Promise<void> {
  await input.storage.deletePrefix(input.derivativesBucket, `derivatives/${input.projectId}/`);
  await input.storage.deletePrefix(input.originalsBucket, `originals/${input.projectId}/`);
  await input.db
    .update(projects)
    .set({
      duplicateState: "failed",
      duplicateError: input.error.slice(0, 500),
      duplicateFinishedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(projects.id, input.projectId));
}
