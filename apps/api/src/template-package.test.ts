import {
  basePageFingerprints,
  createTemplateSizeVariant,
  documentSchema,
  ensureTemplateOriginIds,
  markTemplateVariantReviewed,
  templateVariantsSchema,
  variantOutOfDatePageKeys,
  type PhotoBookDocument,
} from "@photobook/document";
import { getProductRules } from "@photobook/projects";
import type { ObjectStorage } from "@photobook/storage";
import { templateAssets, templateVersions } from "@photobook/db/schema";
import { and, eq } from "drizzle-orm";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

import { exportTemplatePackage, importTemplatePackage } from "./lib/template-package";
import { createTestApp, signInUser } from "./test-helpers";

const origin = "http://localhost:3000";

function jsonHeaders(cookie: string) {
  return { cookie, origin, "content-type": "application/json" };
}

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
  async headObject(input: { bucket: string; key: string }) {
    const value = this.objects.get(this.id(input.bucket, input.key));
    return { sizeBytes: value?.byteLength ?? 0, mimeType: null };
  }
}

function checksum(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

describe("template package export and import", () => {
  it("round-trips a published draft package with assets and validates checksums", async () => {
    const test = await createTestApp();
    const storage = new MemoryStorage();
    try {
      const admin = await signInUser(test.database, { role: "admin", twoFactorEnabled: true });
      const assetBytes = new TextEncoder().encode(
        '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><rect width="40" height="30"/></svg>',
      );
      await storage.putObject({
        bucket: "luma-originals",
        key: "template-assets/test/pattern.svg",
        body: assetBytes,
        mimeType: "image/svg+xml",
      });
      const [asset] = await test.database.db
        .insert(templateAssets)
        .values({
          name: "Test pattern",
          kind: "background",
          url: "",
          mimeType: "image/svg+xml",
          sizeBytes: assetBytes.byteLength,
          widthPx: 40,
          heightPx: 30,
          licence: "CC0 1.0",
          publicUse: true,
          sanitised: true,
          originalFilename: "pattern.svg",
          storageBucket: "luma-originals",
          storageKey: "template-assets/test/pattern.svg",
          checksumSha256: checksum(assetBytes),
        })
        .returning();
      if (!asset) throw new Error("Could not create asset fixture.");

      const created = await test.app.inject({
        method: "POST",
        url: "/v1/admin/templates",
        headers: jsonHeaders(admin.cookie),
        payload: {
          name: "Package round trip",
          slug: "package-round-trip",
          seriesSlug: "custom",
          config: { size: "20x20", binding: "hardcover", cover: "softcover", pageCount: 24 },
        },
      });
      expect(created.statusCode).toBe(201);
      const templateId = created.json<{ id: string }>().id;

      const updated = await test.app.inject({
        method: "PATCH",
        url: `/v1/admin/templates/${templateId}`,
        headers: jsonHeaders(admin.cookie),
        payload: {
          assetIds: [asset.id],
          coverAssetId: asset.id,
          coverAlt: "A warm paper pattern",
          galleryAssets: [{ assetId: asset.id, alt: "Paper detail", focusX: 40, focusY: 60 }],
        },
      });
      expect(updated.statusCode).toBe(200);

      const exported = await exportTemplatePackage(test.database.db, storage, {
        templateIds: [templateId],
      });
      expect(exported.bytes.byteLength).toBeGreaterThan(0);
      expect(exported.manifest.assets).toHaveLength(1);
      expect(exported.manifest.files).toHaveLength(2);
      const unzipped = unzipSync(exported.bytes);
      const manifest = JSON.parse(strFromU8(unzipped["manifest.json"] ?? new Uint8Array()));
      expect(manifest.format).toBe("luma-template-package");
      expect(manifest.formatVersion).toBe(1);
      expect(manifest.assets[0].licence).toBe("CC0 1.0");
      expect(
        manifest.files.some((file: { sha256: string }) => file.sha256 === checksum(assetBytes)),
      ).toBe(true);

      const preview = await importTemplatePackage(test.database.db, storage, {
        bytes: exported.bytes,
        dryRun: true,
        conflictPolicy: "rename",
      });
      expect(preview.dryRun).toBe(true);
      expect(preview.templates[0]?.action).toBe("rename");
      expect(preview.assets.created).toBe(0);
      expect(preview.assets.reused).toBe(1);

      const imported = await importTemplatePackage(test.database.db, storage, {
        bytes: exported.bytes,
        conflictPolicy: "rename",
        actorUserId: admin.userId,
      });
      expect(imported.createdTemplateIds).toHaveLength(1);

      const detail = await test.app.inject({
        method: "GET",
        url: `/v1/admin/templates/${imported.createdTemplateIds[0]}`,
        headers: { cookie: admin.cookie },
      });
      expect(detail.statusCode).toBe(200);
      expect(detail.json().status).toBe("draft");
      expect(detail.json().name).toBe("Package round trip");

      const files = unzipSync(exported.bytes);
      const assetFile = manifest.assets[0].file as string;
      const original = files[assetFile];
      if (!original) throw new Error("Missing exported asset file.");
      files[assetFile] = new Uint8Array([...original, 0]);
      const tampered = zipSync(files);
      await expect(
        importTemplatePackage(test.database.db, storage, {
          bytes: tampered,
          dryRun: true,
          conflictPolicy: "rename",
        }),
      ).rejects.toThrow(/checksum/i);

      const conflictFail = await importTemplatePackage(test.database.db, storage, {
        bytes: exported.bytes,
        dryRun: true,
        conflictPolicy: "fail",
      }).catch((error: unknown) => error);
      expect(conflictFail).toBeInstanceOf(Error);
      expect((conflictFail as Error).message).toMatch(/already exists|conflict/i);
    } finally {
      await test.close();
    }
  }, 120_000);

  it("exports asset references from the published operating version when no draft remains", async () => {
    const test = await createTestApp();
    const storage = new MemoryStorage();
    try {
      const admin = await signInUser(test.database, { role: "admin", twoFactorEnabled: true });
      const assetBytes = new TextEncoder().encode(
        '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><rect width="40" height="30"/></svg>',
      );
      await storage.putObject({
        bucket: "luma-originals",
        key: "template-assets/published-sample/sample.svg",
        body: assetBytes,
        mimeType: "image/svg+xml",
      });
      const [asset] = await test.database.db
        .insert(templateAssets)
        .values({
          name: "Published sample",
          kind: "sample_photo",
          url: "",
          mimeType: "image/svg+xml",
          sizeBytes: assetBytes.byteLength,
          widthPx: 40,
          heightPx: 30,
          licence: "CC0 1.0",
          publicUse: true,
          originalFilename: "sample.svg",
          storageBucket: "luma-originals",
          storageKey: "template-assets/published-sample/sample.svg",
          checksumSha256: checksum(assetBytes),
        })
        .returning();
      if (!asset) throw new Error("Could not create sample fixture.");

      const created = await test.app.inject({
        method: "POST",
        url: "/v1/admin/templates",
        headers: jsonHeaders(admin.cookie),
        payload: {
          name: "Published sample package",
          slug: "published-sample-package",
          seriesSlug: "custom",
          config: { size: "20x20", binding: "hardcover", cover: "softcover", pageCount: 24 },
        },
      });
      expect(created.statusCode).toBe(201);
      const templateId = created.json<{ id: string }>().id;

      const [draft] = await test.database.db
        .select()
        .from(templateVersions)
        .where(
          and(eq(templateVersions.templateId, templateId), eq(templateVersions.status, "draft")),
        );
      if (!draft) throw new Error("Missing template draft.");
      const document = structuredClone(draft.document) as Record<string, unknown> & {
        assets: Record<string, unknown>;
        cover: { elements: Array<Record<string, unknown>> };
      };
      document.assets[asset.id] = {
        photoId: asset.id,
        originalKey: "",
        editKey: "",
        widthPx: 40,
        heightPx: 30,
        templateAssetId: asset.id,
      };
      const frame = document.cover.elements.find((element) => element.type === "photo-frame");
      if (!frame) throw new Error("Missing cover photo frame.");
      frame.photoId = asset.id;
      frame.templatePhotoSlot = {
        orientation: "any",
        role: "standard",
        priority: 0,
        mayBeEmpty: true,
        samplePhotoId: asset.id,
        sampleAssetId: asset.id,
      };
      await test.database.db
        .update(templateVersions)
        .set({ status: "published", document, publishedAt: new Date() })
        .where(eq(templateVersions.id, draft.id));

      const exported = await exportTemplatePackage(test.database.db, storage, {
        templateIds: [templateId],
      });
      expect(exported.manifest.assets.map((entry) => entry.id)).toContain(asset.id);
      expect(exported.manifest.files).toHaveLength(2);
      const preview = await importTemplatePackage(test.database.db, storage, {
        bytes: exported.bytes,
        dryRun: true,
        conflictPolicy: "rename",
      });
      expect(preview.templates[0]?.action).toBe("rename");
      expect(preview.assets.reused).toBe(1);
    } finally {
      await test.close();
    }
  }, 120_000);

  it("round-trips variants and remaps every asset reference across environments", async () => {
    const source = await createTestApp();
    const destination = await createTestApp();
    const sourceStorage = new MemoryStorage();
    const destinationStorage = new MemoryStorage();
    try {
      const admin = await signInUser(source.database, { role: "admin", twoFactorEnabled: true });
      const assetBytes = new TextEncoder().encode(
        '<svg xmlns="http://www.w3.org/2000/svg" width="60" height="40"><rect width="60" height="40" fill="#d97706"/></svg>',
      );
      await sourceStorage.putObject({
        bucket: "luma-originals",
        key: "template-assets/variant-package/sample.svg",
        body: assetBytes,
        mimeType: "image/svg+xml",
      });
      const [asset] = await source.database.db
        .insert(templateAssets)
        .values({
          name: "Variant package sample",
          kind: "sample_photo",
          url: "",
          mimeType: "image/svg+xml",
          sizeBytes: assetBytes.byteLength,
          widthPx: 60,
          heightPx: 40,
          licence: "CC0 1.0",
          publicUse: true,
          sanitised: true,
          originalFilename: "sample.svg",
          storageBucket: "luma-originals",
          storageKey: "template-assets/variant-package/sample.svg",
          checksumSha256: checksum(assetBytes),
        })
        .returning();
      if (!asset) throw new Error("Could not create variant asset fixture.");

      const created = await source.app.inject({
        method: "POST",
        url: "/v1/admin/templates",
        headers: jsonHeaders(admin.cookie),
        payload: {
          name: "Variant package round trip",
          slug: "variant-package-round-trip",
          seriesSlug: "custom",
          config: { size: "20x20", binding: "hardcover", cover: "softcover", pageCount: 24 },
        },
      });
      expect(created.statusCode).toBe(201);
      const templateId = created.json<{ id: string }>().id;
      const updated = await source.app.inject({
        method: "PATCH",
        url: `/v1/admin/templates/${templateId}`,
        headers: jsonHeaders(admin.cookie),
        payload: {
          assetIds: [asset.id],
          coverAssetId: asset.id,
          galleryAssets: [{ assetId: asset.id, alt: "Sample detail", focusX: 40, focusY: 60 }],
        },
      });
      expect(updated.statusCode).toBe(200);

      const [draft] = await source.database.db
        .select()
        .from(templateVersions)
        .where(
          and(eq(templateVersions.templateId, templateId), eq(templateVersions.status, "draft")),
        );
      if (!draft) throw new Error("Missing draft for variant package fixture.");
      const baseDocument = ensureTemplateOriginIds(
        documentSchema.parse(structuredClone(draft.document)),
      );
      baseDocument.assets[asset.id] = {
        photoId: asset.id,
        originalKey: "",
        editKey: "",
        widthPx: 60,
        heightPx: 40,
        templateAssetId: asset.id,
      };
      const coverFrame = baseDocument.cover.elements.find(
        (element) => element.type === "photo-frame",
      );
      if (!coverFrame || coverFrame.type !== "photo-frame") {
        throw new Error("Missing cover photo frame.");
      }
      coverFrame.photoId = asset.id;
      coverFrame.templatePhotoSlot = {
        orientation: "landscape",
        role: "hero",
        priority: 1,
        mayBeEmpty: true,
        samplePhotoId: asset.id,
        sampleAssetId: asset.id,
      };
      const rawVariant = createTemplateSizeVariant(baseDocument, "a4", {
        rules: getProductRules(),
        now: "2026-12-15T00:00:00.000Z",
      });
      const variant = markTemplateVariantReviewed(rawVariant, baseDocument, {
        rules: getProductRules(),
        now: "2026-12-15T00:00:00.000Z",
      });
      await source.database.db
        .update(templateVersions)
        .set({
          document: baseDocument as unknown as Record<string, unknown>,
          baseSizeId: baseDocument.product.size,
          variants: { a4: variant } as unknown as Record<string, unknown>,
        })
        .where(eq(templateVersions.id, draft.id));

      const exported = await exportTemplatePackage(source.database.db, sourceStorage, {
        templateIds: [templateId],
      });
      expect(exported.manifest.assets.map((entry) => entry.id)).toContain(asset.id);

      const imported = await importTemplatePackage(destination.database.db, destinationStorage, {
        bytes: exported.bytes,
        conflictPolicy: "rename",
      });
      expect(imported.createdTemplateIds).toHaveLength(1);
      const importedTemplateId = imported.createdTemplateIds[0]!;
      expect(importedTemplateId).not.toBe(templateId);

      const destinationAssets = await destination.database.db.select().from(templateAssets);
      const remappedAsset = destinationAssets.find(
        (row) => row.checksumSha256 === checksum(assetBytes),
      );
      if (!remappedAsset) throw new Error("Imported asset was not remapped into destination.");
      expect(remappedAsset.id).not.toBe(asset.id);

      const destAdmin = await signInUser(destination.database, {
        role: "admin",
        twoFactorEnabled: true,
      });
      const detail = await destination.app.inject({
        method: "GET",
        url: `/v1/admin/templates/${importedTemplateId}`,
        headers: { cookie: destAdmin.cookie },
      });
      expect(detail.statusCode).toBe(200);
      const body = detail.json<{
        draft: { document: PhotoBookDocument; variants: Record<string, unknown> };
      }>();
      const importedBase = ensureTemplateOriginIds(documentSchema.parse(body.draft.document));
      const importedVariants = templateVariantsSchema.parse(body.draft.variants);
      expect(importedBase.projectId).toBe(`template:${importedTemplateId}`);
      expect(importedBase.template?.id).toBe(importedTemplateId);
      expect(importedBase.assets[asset.id]).toBeUndefined();
      expect(importedBase.assets[remappedAsset.id]).toMatchObject({
        photoId: remappedAsset.id,
        templateAssetId: remappedAsset.id,
      });
      const importedCoverFrame = importedBase.cover.elements.find(
        (element) => element.type === "photo-frame",
      );
      if (!importedCoverFrame || importedCoverFrame.type !== "photo-frame") {
        throw new Error("Missing imported cover photo frame.");
      }
      expect(importedCoverFrame.photoId).toBe(remappedAsset.id);
      expect(importedCoverFrame.templatePhotoSlot).toMatchObject({
        samplePhotoId: remappedAsset.id,
        sampleAssetId: remappedAsset.id,
      });

      const importedVariant = importedVariants.a4;
      expect(importedVariant).toBeTruthy();
      expect(importedVariant?.status).toBe("reviewed");
      expect(importedVariant?.document.product.size).toBe("a4");
      expect(importedVariant?.document.projectId).toBe(`template:${importedTemplateId}`);
      expect(importedVariant?.document.template?.id).toBe(importedTemplateId);
      expect(importedVariant?.document.assets[asset.id]).toBeUndefined();
      expect(importedVariant?.document.assets[remappedAsset.id]).toMatchObject({
        photoId: remappedAsset.id,
        templateAssetId: remappedAsset.id,
      });
      const importedVariantCover = importedVariant?.document.cover.elements.find(
        (element) => element.type === "photo-frame",
      );
      if (!importedVariantCover || importedVariantCover.type !== "photo-frame") {
        throw new Error("Missing imported variant cover photo frame.");
      }
      expect(importedVariantCover.photoId).toBe(remappedAsset.id);
      expect(importedVariantCover.templatePhotoSlot).toMatchObject({
        samplePhotoId: remappedAsset.id,
        sampleAssetId: remappedAsset.id,
      });
      const importedBaseFingerprints = basePageFingerprints(importedBase);
      const oldFingerprints = basePageFingerprints(baseDocument);
      for (const [pageKey, meta] of Object.entries(importedVariant?.pages ?? {})) {
        expect(meta.baseFingerprint).toBe(importedBaseFingerprints.get(pageKey));
        expect(importedVariant?.pages[pageKey]?.baseChanged).toBe(false);
        expect(importedVariant?.pages[pageKey]?.needsReview).toBe(false);
      }
      const coverPageKey =
        importedBase.cover.pages[0]?.sourcePageKey ?? importedBase.cover.pages[0]!.id;
      expect(importedBaseFingerprints.get(coverPageKey)).not.toBe(
        oldFingerprints.get(coverPageKey),
      );
      expect(variantOutOfDatePageKeys(importedBase, importedVariant!)).toEqual([]);
    } finally {
      await Promise.all([source.close(), destination.close()]);
    }
  }, 120_000);

  it("rejects a package without a manifest", async () => {
    const test = await createTestApp();
    const storage = new MemoryStorage();
    try {
      const bytes = zipSync({ "template.json": strToU8("{}") });
      await expect(
        importTemplatePackage(test.database.db, storage, {
          bytes,
          dryRun: true,
        }),
      ).rejects.toThrow(/manifest/i);
    } finally {
      await test.close();
    }
  }, 60_000);
});
