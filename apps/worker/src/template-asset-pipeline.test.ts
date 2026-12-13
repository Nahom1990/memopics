import { createTestDatabase, type TestDatabase } from "@photobook/db/test-utils";
import { templateAssetVersions, templateAssets } from "@photobook/db/schema";
import type { ObjectStorage } from "@photobook/storage";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { processTemplateAsset } from "./template-asset-pipeline";

class MemoryStorage implements ObjectStorage {
  readonly objects = new Map<string, Uint8Array>();
  private id(bucket: string, key: string) {
    return `${bucket}/${key}`;
  }
  async createMultipartUpload() {
    return { uploadId: "test-upload" };
  }
  async signPart() {
    return "https://storage.test/part";
  }
  async completeMultipartUpload() {}
  async abortMultipartUpload() {}
  async listParts() {
    return [];
  }
  async putObject(input: {
    bucket: string;
    key: string;
    body: Uint8Array | Buffer;
    mimeType: string;
  }) {
    this.objects.set(this.id(input.bucket, input.key), new Uint8Array(input.body));
  }
  async getObject(input: { bucket: string; key: string }) {
    const value = this.objects.get(this.id(input.bucket, input.key));
    if (!value) throw new Error("Object not found");
    return value;
  }
  async signedGetUrl() {
    return "https://storage.test/signed";
  }
  async deleteObject(bucket: string, key: string) {
    this.objects.delete(this.id(bucket, key));
  }
  async deletePrefix() {
    return 0;
  }
  async headObject(input: { bucket: string; key: string }) {
    const value = this.objects.get(this.id(input.bucket, input.key));
    return { sizeBytes: value?.byteLength ?? 0, mimeType: null };
  }
}

let database: TestDatabase;

beforeAll(async () => {
  database = await createTestDatabase();
}, 120_000);

afterAll(async () => {
  await database.close();
});

async function createAsset(input: {
  mimeType: string;
  bytes: Uint8Array;
  kind?: "sample_photo" | "cover_image" | "background";
}) {
  const bucket = "luma-originals";
  const key = `template-assets/${crypto.randomUUID()}/v1/original.bin`;
  const [asset] = await database.db
    .insert(templateAssets)
    .values({
      name: "Test asset",
      kind: input.kind ?? "sample_photo",
      url: "",
      mimeType: input.mimeType,
      sizeBytes: input.bytes.byteLength,
      licence: "CC0 1.0",
      publicUse: true,
      processingState: "uploading",
      currentVersion: 1,
    })
    .returning();
  if (!asset) throw new Error("Could not create asset");
  await database.db.insert(templateAssetVersions).values({
    assetId: asset.id,
    version: 1,
    originalFilename: "original.bin",
    bucket,
    objectKey: key,
    mimeType: input.mimeType,
    sizeBytes: input.bytes.byteLength,
  });
  const storage = new MemoryStorage();
  await storage.putObject({ bucket, key, body: input.bytes, mimeType: input.mimeType });
  return { asset, storage };
}

describe("template asset pipeline", () => {
  it("generates raster derivatives and dpi metadata", async () => {
    const bytes = await sharp({
      create: { width: 2000, height: 1500, channels: 3, background: "#d4b483" },
    })
      .jpeg({ quality: 90 })
      .toBuffer();
    const { asset, storage } = await createAsset({
      mimeType: "image/jpeg",
      bytes,
    });
    const result = await processTemplateAsset(
      { assetId: asset.id, version: 1 },
      {
        db: database.db,
        storage,
        derivativeBucket: "luma-derivatives",
        maxPixels: 30_000_000,
        maxDimension: 10_000,
      },
    );
    expect(result.state).toBe("ready");
    expect(result.width).toBe(2000);
    expect(result.height).toBe(1500);
    expect(storage.objects.size).toBe(6);
    const [stored] = await database.db
      .select()
      .from(templateAssets)
      .where(eq(templateAssets.id, asset.id));
    expect(stored?.processingState).toBe("ready");
    expect(stored?.storageKey).toContain("original.bin");
    expect(stored?.derivatives).toMatchObject({
      thumb: { bucket: "luma-derivatives" },
      card: { bucket: "luma-derivatives" },
      detail: { bucket: "luma-derivatives" },
      edit: { bucket: "luma-derivatives" },
      social: { bucket: "luma-derivatives" },
    });
    expect(Object.keys(stored?.dpi ?? {}).length).toBeGreaterThan(0);
  }, 60_000);

  it("sanitises SVG files and records removed items", async () => {
    const svg = new TextEncoder().encode(
      '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><script>alert(1)</script><rect width="10" height="10" onclick="alert(2)"/></svg>',
    );
    const { asset, storage } = await createAsset({
      mimeType: "image/svg+xml",
      bytes: svg,
    });
    const result = await processTemplateAsset(
      { assetId: asset.id, version: 1 },
      { db: database.db, storage, derivativeBucket: "luma-derivatives" },
    );
    expect(result.state).toBe("ready");
    expect(result.width).toBe(300);
    expect(result.height).toBe(200);
    const [stored] = await database.db
      .select()
      .from(templateAssets)
      .where(eq(templateAssets.id, asset.id));
    expect(stored?.sanitised).toBe(true);
    expect(stored?.metadata.sanitisedRemoved).toEqual(
      expect.arrayContaining(["script element", "event handler"]),
    );
    expect(stored?.checksumSha256).toMatch(/^[a-f0-9]{64}$/);
  }, 60_000);

  it("fails a mismatched file type without destroying the asset id", async () => {
    const { asset, storage } = await createAsset({
      mimeType: "image/jpeg",
      bytes: new TextEncoder().encode("<html>not an image</html>"),
    });
    const result = await processTemplateAsset(
      { assetId: asset.id, version: 1 },
      { db: database.db, storage, derivativeBucket: "luma-derivatives" },
    );
    expect(result.state).toBe("failed");
    const [stored] = await database.db
      .select()
      .from(templateAssets)
      .where(eq(templateAssets.id, asset.id));
    expect(stored?.id).toBe(asset.id);
    expect(stored?.processingState).toBe("failed");
    expect(stored?.failureReason).toMatch(/JPEG, PNG, WebP, HEIC or SVG/i);
  }, 60_000);
});
