import { randomFillSync } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { createTestDatabase, type TestDatabase } from "@photobook/db/test-utils";
import {
  photoDerivatives,
  photos,
  projectProductConfigs,
  projects,
  users,
} from "@photobook/db/schema";
import type { ObjectStorage } from "@photobook/storage";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { processPhoto } from "./image-pipeline";

class MemoryStorage implements ObjectStorage {
  readonly objects = new Map<string, Uint8Array>();

  private id(bucket: string, key: string): string {
    return `${bucket}/${key}`;
  }

  async createMultipartUpload(): Promise<{ uploadId: string }> {
    return { uploadId: "test-upload" };
  }

  async signPart(): Promise<string> {
    return "https://storage.test/part";
  }

  async completeMultipartUpload(): Promise<void> {}

  async abortMultipartUpload(): Promise<void> {}

  async listParts(): Promise<Array<{ partNumber: number; etag: string }>> {
    return [];
  }

  async putObject(input: {
    bucket: string;
    key: string;
    body: Uint8Array | Buffer;
    mimeType: string;
  }): Promise<void> {
    this.objects.set(this.id(input.bucket, input.key), new Uint8Array(input.body));
  }

  async getObject(input: { bucket: string; key: string }): Promise<Uint8Array> {
    const value = this.objects.get(this.id(input.bucket, input.key));
    if (!value) throw new Error("Object not found");
    return value;
  }

  async signedGetUrl(): Promise<string> {
    return "https://storage.test/signed";
  }

  async deleteObject(bucket: string, key: string): Promise<void> {
    this.objects.delete(this.id(bucket, key));
  }

  async deletePrefix(): Promise<number> {
    return 0;
  }

  async headObject(input: { bucket: string; key: string }): Promise<{
    sizeBytes: number;
    mimeType: string | null;
  }> {
    const value = this.objects.get(this.id(input.bucket, input.key));
    return { sizeBytes: value?.byteLength ?? 0, mimeType: null };
  }
}

let database: TestDatabase;
let storage: MemoryStorage;
let sequence = 0;

async function noiseImage(width = 2400, height = 2400): Promise<Buffer> {
  const raw = Buffer.alloc(width * height * 3);
  randomFillSync(raw);
  return sharp(raw, { raw: { width, height, channels: 3 } })
    .jpeg({ quality: 90 })
    .toBuffer();
}

async function setupPhoto(
  buffer: Buffer,
  options: {
    declaredMimeType?: string;
    size?: "20x20" | "a4" | "a5" | "8x10";
  } = {},
) {
  sequence += 1;
  const [user] = await database.db
    .insert(users)
    .values({ email: `pipeline-${sequence}@luma.test` })
    .returning();
  if (!user) throw new Error("Failed to create user");
  const [project] = await database.db
    .insert(projects)
    .values({ userId: user.id, title: `Pipeline ${sequence}`, status: "draft" })
    .returning();
  if (!project) throw new Error("Failed to create project");
  await database.db.insert(projectProductConfigs).values({
    projectId: project.id,
    sizeKey: options.size ?? "20x20",
    bindingKey: "hardcover",
    coverKey: "photo-wrap",
    pageCount: 24,
  });
  const key = `originals/${project.id}/photo.jpg`;
  storage.objects.set(`luma-originals/${key}`, new Uint8Array(buffer));
  const [photo] = await database.db
    .insert(photos)
    .values({
      projectId: project.id,
      originalBucket: "luma-originals",
      originalKey: key,
      originalFilename: "fixture.jpg",
      originalSizeBytes: buffer.byteLength,
      declaredMimeType: options.declaredMimeType ?? "image/jpeg",
      state: "processing",
      processingStartedAt: new Date(),
    })
    .returning();
  if (!photo) throw new Error("Failed to create photo");
  return { project, photo };
}

async function readPhoto(photoId: string) {
  const [photo] = await database.db.select().from(photos).where(eq(photos.id, photoId));
  return photo;
}

beforeAll(async () => {
  database = await createTestDatabase();
  storage = new MemoryStorage();
});

afterAll(async () => {
  await database.close();
});

describe("worker image pipeline", () => {
  it("generates derivatives and metadata for a normal JPEG", async () => {
    const image = await noiseImage(1600, 1600);
    const { project, photo } = await setupPhoto(image);

    const result = await processPhoto(
      { photoId: photo.id, projectId: project.id },
      {
        db: database.db,
        storage,
        derivativesBucketName: "luma-derivatives",
        limits: { maxPixels: 30_000_000, maxDimension: 10_000 },
      },
    );

    expect(result.state).toBe("ready");
    expect(result.width).toBe(1600);
    expect(result.height).toBe(1600);
    expect(result.perceptualHash).toMatch(/^[0-9a-f]{16}$/);
    expect(result.dpi["20x20"]?.status).toBe("good");
    expect(storage.objects.size).toBe(4);
    expect(await database.db.select().from(photoDerivatives)).toHaveLength(3);
    const updated = await readPhoto(photo.id);
    expect(updated?.processedAt).not.toBeNull();
    expect(updated?.exif).toBeTypeOf("object");
  });

  it("applies EXIF orientation before measuring", async () => {
    const raw = Buffer.alloc(1200 * 800 * 3);
    randomFillSync(raw);
    const image = await sharp(raw, { raw: { width: 1200, height: 800, channels: 3 } })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();
    const { project, photo } = await setupPhoto(image);

    const result = await processPhoto(
      { photoId: photo.id, projectId: project.id },
      { db: database.db, storage, derivativesBucketName: "luma-derivatives" },
    );

    expect(result.width).toBe(800);
    expect(result.height).toBe(1200);
  });

  it("decodes a HEIC file through the libheif fallback", async () => {
    const image = await readFile(join(__dirname, "__fixtures__", "example.heic"));
    const { project, photo } = await setupPhoto(image, { declaredMimeType: "image/heic" });

    const result = await processPhoto(
      { photoId: photo.id, projectId: project.id },
      { db: database.db, storage, derivativesBucketName: "luma-derivatives" },
    );

    expect(result.state).not.toBe("failed");
    expect(result.width).toBe(1280);
    expect(result.height).toBe(854);
  });

  it("rejects an image bomb before decoding pixels", async () => {
    const image = await noiseImage(2000, 2000);
    const { project, photo } = await setupPhoto(image);

    const result = await processPhoto(
      { photoId: photo.id, projectId: project.id },
      {
        db: database.db,
        storage,
        derivativesBucketName: "luma-derivatives",
        limits: { maxPixels: 1_000_000, maxDimension: 10_000 },
      },
    );

    expect(result.state).toBe("failed");
    expect(result.failureReason).toMatch(/too large/i);
    expect((await readPhoto(photo.id))?.state).toBe("failed");
  });

  it("marks truncated and wrong-extension files as failed with human reasons", async () => {
    const normal = await noiseImage(1200, 800);
    const truncated = normal.subarray(0, 220);
    const first = await setupPhoto(truncated);
    const truncatedResult = await processPhoto(
      { photoId: first.photo.id, projectId: first.project.id },
      { db: database.db, storage, derivativesBucketName: "luma-derivatives" },
    );
    expect(truncatedResult.state).toBe("failed");
    expect(truncatedResult.failureReason).toMatch(/read|corrupt/i);

    const png = await sharp({
      create: { width: 1200, height: 800, channels: 3, background: "#336699" },
    })
      .png()
      .toBuffer();
    const second = await setupPhoto(png, { declaredMimeType: "image/jpeg" });
    const mismatchResult = await processPhoto(
      { photoId: second.photo.id, projectId: second.project.id },
      { db: database.db, storage, derivativesBucketName: "luma-derivatives" },
    );
    expect(mismatchResult.state).toBe("failed");
    expect(mismatchResult.failureReason).toMatch(/type does not match/i);
  });

  it("flags a tiny photo as a warning, not a failure", async () => {
    const image = await noiseImage(320, 240);
    const { project, photo } = await setupPhoto(image);

    const result = await processPhoto(
      { photoId: photo.id, projectId: project.id },
      { db: database.db, storage, derivativesBucketName: "luma-derivatives" },
    );

    expect(result.state).toBe("warning");
    expect(result.warnings.map((warning) => warning.code)).toContain("too_small");
  });

  it("flags near-duplicate photos without deleting them", async () => {
    const image = await noiseImage(1600, 1600);
    const first = await setupPhoto(image);
    const firstResult = await processPhoto(
      { photoId: first.photo.id, projectId: first.project.id },
      { db: database.db, storage, derivativesBucketName: "luma-derivatives" },
    );
    expect(firstResult.state).toBe("ready");

    const second = await setupPhoto(image);
    // Reuse the same project so the duplicate detector can compare them.
    await database.db
      .update(photos)
      .set({ projectId: first.project.id })
      .where(eq(photos.id, second.photo.id));

    const secondResult = await processPhoto(
      { photoId: second.photo.id, projectId: first.project.id },
      { db: database.db, storage, derivativesBucketName: "luma-derivatives" },
    );

    expect(secondResult.state).toBe("warning");
    expect(secondResult.warnings.map((warning) => warning.code)).toContain("near_duplicate");
    expect(await readPhoto(second.photo.id)).toBeDefined();
  });
});
