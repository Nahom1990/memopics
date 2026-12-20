import {
  createStarterDocument,
  documentSchema,
  changeDocumentSize,
  templateVariantsSchema,
  type PhotoBookDocument,
} from "@photobook/document";
import type { ProductConfig } from "@photobook/projects";
import { productEvents, projectActivity, templates, templateVersions } from "@photobook/db/schema";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { createTestApp, signInUser, type TestApp } from "./test-helpers";

const origin = "http://localhost:3000";

function jsonHeaders(cookie?: string) {
  return {
    origin,
    "content-type": "application/json",
    ...(cookie ? { cookie } : {}),
  };
}

function guestToken(response: { headers: Record<string, unknown> }): string {
  const header = response.headers["set-cookie"];
  const value = Array.isArray(header) ? header[0] : header;
  const match = typeof value === "string" ? /luma_guest=([^;]+)/.exec(value) : null;
  if (!match?.[1]) throw new Error("No guest cookie in response");
  return decodeURIComponent(match[1]);
}

async function starterFixture(test: TestApp, slug = "wanderlight-travel") {
  const [template] = await test.database.db
    .select()
    .from(templates)
    .where(eq(templates.slug, slug))
    .limit(1);
  if (!template) throw new Error(`Missing starter template ${slug}`);
  const [version] = await test.database.db
    .select()
    .from(templateVersions)
    .where(eq(templateVersions.templateId, template.id))
    .limit(1);
  if (!version) throw new Error("Missing starter version");
  const document = documentSchema.parse(version.document);
  const variants = templateVariantsSchema.parse(version.variants ?? {});
  return { template, version, document, variants };
}

async function createProject(
  test: TestApp,
  templateSlug: string,
  config: Record<string, unknown>,
): Promise<{ id: string; cookie: string; project: { id: string } }> {
  const response = await test.app.inject({
    method: "POST",
    url: "/v1/projects",
    headers: { "idempotency-key": `project-${crypto.randomUUID()}`, origin },
    payload: { templateSlug, title: "Size test book", config },
  });
  if (response.statusCode !== 201) {
    throw new Error(`Create project failed ${response.statusCode}: ${response.body}`);
  }
  const body = response.json<{ project?: { id: string }; id?: string }>();
  const id = body.project?.id ?? body.id;
  if (!id) throw new Error(`No project id in ${response.body}`);
  return { id, cookie: `luma_guest=${encodeURIComponent(guestToken(response))}`, project: { id } };
}

describe("template size variants", () => {
  it("serves reviewed starter variants by default, gates auto variants on the admin flag, and exposes the matrix", async () => {
    const test = await createTestApp();
    try {
      const { template, version } = await starterFixture(test);
      const admin = await signInUser(test.database, { role: "admin", twoFactorEnabled: true });
      const designer = await signInUser(test.database, {
        role: "designer",
        twoFactorEnabled: true,
      });

      expect(version.baseSizeId).toBe("20x20");
      const variants = templateVariantsSchema.parse(version.variants);
      const statuses = Object.values(variants).map((variant) => variant.status);
      expect(statuses).toEqual(expect.arrayContaining(["reviewed", "auto"]));
      expect(statuses.filter((status) => status === "reviewed").length).toBeGreaterThanOrEqual(4);
      const reviewedKeys = Object.entries(variants)
        .filter(([, variant]) => variant.status === "reviewed")
        .map(([key]) => key);
      expect(reviewedKeys).toEqual(expect.arrayContaining(["a5-landscape", "27x27"]));

      const list = await test.app.inject({
        method: "GET",
        url: "/v1/catalog/templates?limit=48",
      });
      expect(list.statusCode).toBe(200);
      const listed = list
        .json<{ items: Array<{ slug: string; availableSizes: Array<{ key: string }> }> }>()
        .items.find((entry) => entry.slug === template.slug);
      expect(listed?.availableSizes.map((entry) => entry.key)).toEqual(
        expect.arrayContaining(["20x20", "8x10", "a5-landscape"]),
      );

      const detailBefore = await test.app.inject({
        method: "GET",
        url: `/v1/catalog/templates/${template.slug}`,
      });
      expect(detailBefore.statusCode).toBe(200);
      const beforeColumns = detailBefore
        .json<{ availableSizes: Array<{ key: string }> }>()
        .availableSizes.map((s) => s.key);

      const forbidden = await test.app.inject({
        method: "PATCH",
        url: `/v1/admin/templates/${template.id}`,
        headers: jsonHeaders(designer.cookie),
        payload: { offerAutoAdaptedSizes: true },
      });
      expect(forbidden.statusCode).toBe(403);

      const matrixBefore = await test.app.inject({
        method: "GET",
        url: `/v1/admin/templates/${template.id}/variant-matrix`,
        headers: { cookie: admin.cookie },
      });
      expect(matrixBefore.statusCode).toBe(200);
      const before = matrixBefore.json<{
        columns: Array<{
          sizeKey: string;
          readyToGenerate: boolean;
          row: { status: string; offered: boolean };
        }>;
      }>();
      expect(before.columns.find((column) => column.sizeKey === "a4")?.row).toMatchObject({
        status: "reviewed",
        offered: true,
      });
      const autoColumn = before.columns.find(
        (column) => column.row.status === "auto" && column.readyToGenerate,
      );
      expect(autoColumn).toBeTruthy();
      if (!autoColumn) throw new Error("No ready auto variant in starter fixture");
      expect(autoColumn.row.offered).toBe(false);
      expect(beforeColumns).not.toContain(autoColumn.sizeKey);

      const enabled = await test.app.inject({
        method: "PATCH",
        url: `/v1/admin/templates/${template.id}`,
        headers: jsonHeaders(admin.cookie),
        payload: { offerAutoAdaptedSizes: true },
      });
      expect(enabled.statusCode).toBe(200);
      expect(enabled.json<{ offerAutoAdaptedSizes: boolean }>().offerAutoAdaptedSizes).toBe(true);

      const matrixAfter = await test.app.inject({
        method: "GET",
        url: `/v1/admin/templates/${template.id}/variant-matrix`,
        headers: { cookie: admin.cookie },
      });
      expect(
        matrixAfter
          .json<{ columns: Array<{ sizeKey: string; row: { offered: boolean } }> }>()
          .columns.find((column) => column.sizeKey === autoColumn.sizeKey)?.row.offered,
      ).toBe(true);

      const detailAfter = await test.app.inject({
        method: "GET",
        url: `/v1/catalog/templates/${template.slug}`,
      });
      expect(
        detailAfter
          .json<{ availableSizes: Array<{ key: string }> }>()
          .availableSizes.map((s) => s.key),
      ).toContain(autoColumn.sizeKey);
    } finally {
      await test.close();
    }
  }, 120_000);

  it("locks, reviews, regenerates and re-adapts variants while preserving locked pages and detecting base changes", async () => {
    const test = await createTestApp();
    try {
      const admin = await signInUser(test.database, { role: "admin", twoFactorEnabled: true });
      const designer = await signInUser(test.database, {
        role: "designer",
        twoFactorEnabled: true,
      });

      const created = await test.app.inject({
        method: "POST",
        url: "/v1/admin/templates",
        headers: jsonHeaders(admin.cookie),
        payload: {
          name: "Variant workflow",
          slug: "variant-workflow-test",
          seriesSlug: "custom",
          config: { size: "20x20", binding: "layflat", cover: "softcover", pageCount: 24 },
        },
      });
      expect(created.statusCode).toBe(201);
      const duplicateId = created.json<{ id: string }>().id;
      const generated = await test.app.inject({
        method: "POST",
        url: `/v1/admin/templates/${duplicateId}/variants/generate`,
        headers: jsonHeaders(admin.cookie),
        payload: { all: true },
      });
      expect(generated.statusCode).toBe(200);
      const generatedSizes = generated.json<{ generated: string[] }>().generated;
      expect(generatedSizes.length).toBeGreaterThanOrEqual(1);
      const variantSize = generatedSizes[0]!;

      const loaded = await test.app.inject({
        method: "GET",
        url: `/v1/admin/templates/${duplicateId}`,
        headers: { cookie: admin.cookie },
      });
      expect(loaded.statusCode).toBe(200);
      const initialDraft = loaded.json<{
        draft: {
          document: PhotoBookDocument;
          baseSizeId: string;
          variants: Record<
            string,
            { document: PhotoBookDocument; pages: Record<string, { adaptation?: string }> }
          >;
        };
      }>().draft;
      expect(initialDraft.baseSizeId).toBe("20x20");
      const a4 = initialDraft.variants[variantSize];
      expect(a4).toBeTruthy();
      if (!a4) throw new Error("Missing generated variant");
      const coverPage = a4.document.cover.pages[0]!;
      const coverKey = coverPage.sourcePageKey ?? coverPage.id;
      const interiorPage = a4.document.spreads[0]!.pages[0]!;
      const interiorPageKey = interiorPage.sourcePageKey ?? interiorPage.id;
      expect(a4.pages[interiorPageKey]).toBeTruthy();

      const lock = await test.app.inject({
        method: "PATCH",
        url: `/v1/admin/templates/${duplicateId}/variants/${variantSize}/pages/${encodeURIComponent(coverKey)}`,
        headers: jsonHeaders(designer.cookie),
        payload: { adaptation: "locked" },
      });
      expect(lock.statusCode).toBe(200);
      expect(
        lock.json<{ variant: { pages: Record<string, { adaptation: string }> } }>().variant.pages[
          coverKey
        ]?.adaptation,
      ).toBe("locked");

      const coverText = a4.document.cover.elements.find((element) => element.type === "text");
      if (!coverText) throw new Error("Starter cover has no text element");
      const lockedDocument = structuredClone(a4.document);
      const lockedElement = lockedDocument.cover.elements.find(
        (element) => element.id === coverText.id,
      );
      if (!lockedElement || lockedElement.type !== "text") throw new Error("Missing cover text");
      lockedElement.content = "LOCKED COVER EDIT";
      const patched = await test.app.inject({
        method: "PATCH",
        url: `/v1/admin/templates/${duplicateId}/variants/${variantSize}`,
        headers: jsonHeaders(designer.cookie),
        payload: { document: lockedDocument },
      });
      expect(patched.statusCode).toBe(200);
      expect(patched.json<{ variant: { status: string } }>().variant.status).toBe("custom");

      const interiorText = lockedDocument.spreads[0]?.elements.find(
        (element) => element.type === "text",
      );
      if (!interiorText || interiorText.type !== "text") throw new Error("Missing interior text");
      interiorText.content = "PAGE EDIT TO RESET";
      const patchedInterior = await test.app.inject({
        method: "PATCH",
        url: `/v1/admin/templates/${duplicateId}/variants/${variantSize}`,
        headers: jsonHeaders(designer.cookie),
        payload: { document: lockedDocument },
      });
      expect(patchedInterior.statusCode).toBe(200);

      const readaptPage = await test.app.inject({
        method: "POST",
        url: `/v1/admin/templates/${duplicateId}/variants/${variantSize}/adapt`,
        headers: jsonHeaders(designer.cookie),
        payload: { pageKey: interiorPageKey },
      });
      expect(readaptPage.statusCode).toBe(200);
      const readapted = readaptPage.json<{
        variant: {
          status: string;
          document: PhotoBookDocument;
          pages: Record<string, { adaptation?: string }>;
        };
      }>().variant;
      expect(JSON.stringify(readapted.document.cover)).toContain("LOCKED COVER EDIT");
      expect(JSON.stringify(readapted.document)).not.toContain("PAGE EDIT TO RESET");
      expect(readapted.pages[coverKey]?.adaptation).toBe("locked");
      expect(readapted.status).toBe("auto");
      expect(readapted.pages[interiorPageKey]).toBeTruthy();

      const reviewed = await test.app.inject({
        method: "PATCH",
        url: `/v1/admin/templates/${duplicateId}/variants/${variantSize}`,
        headers: jsonHeaders(designer.cookie),
        payload: { status: "reviewed" },
      });
      expect(reviewed.statusCode).toBe(200);
      const reviewedVariant = reviewed.json<{
        variant: {
          status: string;
          pages: Record<
            string,
            { adaptation?: string; needsReview?: boolean; baseChanged?: boolean }
          >;
        };
      }>().variant;
      expect(reviewedVariant.status).toBe("reviewed");
      expect(reviewedVariant.pages[coverKey]?.adaptation).toBe("locked");
      expect(
        Object.values(reviewedVariant.pages).every(
          (meta) => !meta.needsReview && !meta.baseChanged,
        ),
      ).toBe(true);

      const baseDocument = structuredClone(initialDraft.document);
      const baseInteriorText = baseDocument.spreads[0]?.elements.find(
        (element) => element.type === "text",
      );
      if (!baseInteriorText || baseInteriorText.type !== "text")
        throw new Error("Missing base interior text");
      baseInteriorText.content = "BASE CHANGED";
      const saveBase = await test.app.inject({
        method: "PUT",
        url: `/v1/admin/templates/${duplicateId}/draft`,
        headers: jsonHeaders(designer.cookie),
        payload: { document: baseDocument, baseSizeId: "20x20" },
      });
      expect(saveBase.statusCode).toBe(200);

      const matrix = await test.app.inject({
        method: "GET",
        url: `/v1/admin/templates/${duplicateId}/variant-matrix`,
        headers: { cookie: admin.cookie },
      });
      expect(matrix.statusCode).toBe(200);
      const a4Row = matrix
        .json<{
          columns: Array<{
            sizeKey: string;
            row: { sizeKey: string; outOfDatePageKeys: string[] };
          }>;
        }>()
        .columns.find((column) => column.sizeKey === variantSize);
      expect(a4Row?.row.outOfDatePageKeys).toContain(interiorPageKey);

      const regenerate = await test.app.inject({
        method: "POST",
        url: `/v1/admin/templates/${duplicateId}/variants/${variantSize}/adapt`,
        headers: jsonHeaders(designer.cookie),
        payload: {},
      });
      expect(regenerate.statusCode).toBe(200);
      const regenerated = regenerate.json<{
        variant: {
          status: string;
          document: PhotoBookDocument;
          pages: Record<string, { adaptation?: string }>;
        };
      }>().variant;
      expect(JSON.stringify(regenerated.document.cover)).toContain("LOCKED COVER EDIT");
      expect(regenerated.pages[coverKey]?.adaptation).toBe("locked");
      expect(regenerated.status).toBe("reviewed");

      const afterMatrix = await test.app.inject({
        method: "GET",
        url: `/v1/admin/templates/${duplicateId}/variant-matrix`,
        headers: { cookie: admin.cookie },
      });
      const a4After = afterMatrix
        .json<{
          columns: Array<{
            sizeKey: string;
            row: { sizeKey: string; outOfDatePageKeys: string[] };
          }>;
        }>()
        .columns.find((column) => column.sizeKey === variantSize);
      expect(a4After?.row.outOfDatePageKeys).toEqual([]);

      const publish = await test.app.inject({
        method: "POST",
        url: `/v1/admin/templates/${duplicateId}/publish`,
        headers: jsonHeaders(admin.cookie),
        payload: { acknowledgeWarnings: true, offerAutoAdaptedSizes: true },
      });
      expect(publish.statusCode).toBe(200);
      const [published] = await test.database.db
        .select()
        .from(templateVersions)
        .where(eq(templateVersions.templateId, duplicateId));
      expect(published?.baseSizeId).toBe("20x20");
      const publishedVariants = templateVariantsSchema.parse(published?.variants ?? {});
      expect(publishedVariants[variantSize]?.status).toBe("reviewed");
      expect(JSON.stringify(publishedVariants[variantSize]?.document.cover)).toContain(
        "LOCKED COVER EDIT",
      );

      const immutable = await test.app.inject({
        method: "PATCH",
        url: `/v1/admin/templates/${duplicateId}/variants/${variantSize}`,
        headers: jsonHeaders(admin.cookie),
        payload: { status: "auto" },
      });
      expect(immutable.statusCode).toBe(409);
    } finally {
      await test.close();
    }
  }, 120_000);

  it("rejects explicitly generating a size whose combination is not ready", async () => {
    const test = await createTestApp();
    try {
      const admin = await signInUser(test.database, { role: "admin", twoFactorEnabled: true });
      const created = await test.app.inject({
        method: "POST",
        url: "/v1/admin/templates",
        headers: jsonHeaders(admin.cookie),
        payload: {
          name: "Not ready variants",
          slug: "not-ready-variants",
          seriesSlug: "custom",
          config: { size: "20x20", binding: "layflat", cover: "photo-wrap", pageCount: 24 },
        },
      });
      expect(created.statusCode).toBe(201);
      const id = created.json<{ id: string }>().id;
      const generated = await test.app.inject({
        method: "POST",
        url: `/v1/admin/templates/${id}/variants/generate`,
        headers: jsonHeaders(admin.cookie),
        payload: { sizes: ["40x40"] },
      });
      expect(generated.statusCode).toBe(200);
      expect(
        generated.json<{ generated: string[]; skipped: Array<{ sizeKey: string }> }>().generated,
      ).not.toContain("40x40");
      expect(
        generated.json<{ skipped: Array<{ sizeKey: string }> }>().skipped.map((s) => s.sizeKey),
      ).toContain("40x40");
    } finally {
      await test.close();
    }
  }, 120_000);
});

function addCustomerContent(document: PhotoBookDocument, photoId: string): PhotoBookDocument {
  const next = structuredClone(document);
  const spread = next.spreads[0]!;
  const textTemplate = spread.elements.find((element) => element.type === "text");
  const nextZ = Math.max(0, ...spread.elements.map((element) => element.z ?? 0)) + 1;
  const base = textTemplate
    ? structuredClone(textTemplate)
    : {
        id: "base-text",
        type: "text" as const,
        x: 10,
        y: 10,
        w: 40,
        h: 12,
        rotation: 0,
        opacity: 1,
        content: "Text",
        style: {
          fontFamily: "Manrope",
          fontFallbackFamily: null,
          fontSizePt: 12,
          weight: 400,
          italic: false,
          color: "#1f2937",
          align: "left" as const,
          lineHeight: 1.25,
          letterSpacingPt: 0,
        },
      };
  const customerText = {
    ...base,
    id: "customer-text-1",
    x: 15,
    y: 20,
    w: 42,
    h: 14,
    rotation: 0,
    opacity: 1,
    z: nextZ,
    type: "text" as const,
    content: "Customer caption",
    style: {
      ...("style" in base && base.style
        ? structuredClone(base.style)
        : {
            fontFamily: "Manrope",
            fontFallbackFamily: null,
            fontSizePt: 12,
            weight: 400,
            italic: false,
            color: "#1f2937",
            align: "left" as const,
            lineHeight: 1.25,
            letterSpacingPt: 0,
          }),
      color: "#b91c1c",
    },
  } as never;
  delete (customerText as Record<string, unknown>).templateElementId;
  delete (customerText as Record<string, unknown>).slotId;
  delete (customerText as Record<string, unknown>).templateSlot;

  const customerPhoto = {
    id: "customer-photo-1",
    type: "photo-frame" as const,
    x: 20,
    y: 40,
    w: 48,
    h: 36,
    rotation: 0,
    opacity: 1,
    z: nextZ + 1,
    photoId,
    crop: { x: 0.1, y: 0.2, w: 0.6, h: 0.5, zoom: 1.2, panX: 0.3, panY: 0.7, straighten: 2 },
    adjustments: {
      brightness: 0.1,
      contrast: 0.2,
      saturation: -0.1,
      warmth: 0.3,
      tint: 0,
      highlights: 0,
      shadows: 0,
      sharpness: 0.2,
      vignette: 0,
      blackAndWhite: false,
      presetId: null,
    },
    border: { widthMm: 1, color: "#ffffff" },
    shadow: true,
  };
  spread.elements.push(customerText, customerPhoto as never);
  next.assets[photoId] = {
    photoId,
    originalKey: "",
    editKey: "",
    widthPx: 3000,
    heightPx: 2000,
  };
  return next;
}

describe("project size changes", () => {
  it("maps template books by origin while preserving customer content, validates candidates, rejects conflicts and records events", async () => {
    const test = await createTestApp();
    try {
      const admin = await signInUser(test.database, { role: "admin", twoFactorEnabled: true });
      const baseConfig: ProductConfig = {
        size: "20x20",
        binding: "layflat",
        cover: "softcover",
        pageCount: 24,
      };
      const createdTemplate = await test.app.inject({
        method: "POST",
        url: "/v1/admin/templates",
        headers: jsonHeaders(admin.cookie),
        payload: {
          name: "Size change template",
          slug: "size-change-template",
          seriesSlug: "custom",
          config: baseConfig,
        },
      });
      expect(createdTemplate.statusCode).toBe(201);
      const templateId = createdTemplate.json<{ id: string }>().id;
      const templateDraft = createdTemplate.json<{
        draft: { document: PhotoBookDocument };
      }>().draft;
      for (const spread of templateDraft.document.spreads) {
        spread.optional = false;
        spread.repeatable = false;
        spread.minRepeats = 0;
        spread.maxRepeats = 1;
      }
      const saveTemplate = await test.app.inject({
        method: "PUT",
        url: `/v1/admin/templates/${templateId}/draft`,
        headers: jsonHeaders(admin.cookie),
        payload: { document: templateDraft.document, baseSizeId: "20x20" },
      });
      expect(saveTemplate.statusCode).toBe(200);
      const generated = await test.app.inject({
        method: "POST",
        url: `/v1/admin/templates/${templateId}/variants/generate`,
        headers: jsonHeaders(admin.cookie),
        payload: { all: true },
      });
      expect(generated.statusCode).toBe(200);
      const generatedSizes = generated.json<{ generated: string[] }>().generated;
      expect(generatedSizes.length).toBeGreaterThanOrEqual(2);
      const targetSize = generatedSizes[0]!;
      const secondTargetSize = generatedSizes[1]!;
      for (const size of [targetSize, secondTargetSize]) {
        const reviewed = await test.app.inject({
          method: "PATCH",
          url: `/v1/admin/templates/${templateId}/variants/${size}`,
          headers: jsonHeaders(admin.cookie),
          payload: { status: "reviewed" },
        });
        expect(reviewed.statusCode).toBe(200);
      }
      const published = await test.app.inject({
        method: "POST",
        url: `/v1/admin/templates/${templateId}/publish`,
        headers: jsonHeaders(admin.cookie),
        payload: { acknowledgeWarnings: true },
      });
      expect(published.statusCode).toBe(200);

      const project = await createProject(test, "size-change-template", baseConfig);
      const loadedDoc = await test.app.inject({
        method: "GET",
        url: `/v1/projects/${project.id}/document`,
        headers: { cookie: project.cookie },
      });
      expect(loadedDoc.statusCode).toBe(200);
      const document = documentSchema.parse(loadedDoc.json<{ document: unknown }>().document);
      const revised = addCustomerContent(document, "photo-1");
      const save = await test.app.inject({
        method: "PUT",
        url: `/v1/projects/${project.id}/document`,
        headers: {
          ...jsonHeaders(project.cookie),
          "if-match": `"${loadedDoc.json<{ revision: number }>().revision}"`,
        },
        payload: { document: revised },
      });
      if (save.statusCode !== 200) throw new Error(`Save legacy document failed: ${save.body}`);
      const { revision } = save.json<{ revision: number }>();

      const options = await test.app.inject({
        method: "GET",
        url: `/v1/projects/${project.id}/size-change/options`,
        headers: { cookie: project.cookie },
      });
      expect(options.statusCode).toBe(200);
      const parsedOptions = options.json<{
        currentSize: string;
        options: Array<{
          sizeKey: string;
          available: boolean;
          current: boolean;
          reason: string | null;
        }>;
      }>();
      expect(parsedOptions.currentSize).toBe(baseConfig.size);
      const targetOption = parsedOptions.options.find((option) => option.sizeKey === targetSize);
      expect(targetOption).toMatchObject({
        available: true,
      });
      const unadapted = parsedOptions.options.find(
        (option) =>
          !option.current && option.sizeKey !== targetSize && option.sizeKey !== secondTargetSize,
      );
      if (unadapted) {
        expect(unadapted.available).toBe(false);
        expect(unadapted.reason).toMatch(/adapted|unavailable|enabled|print|offered/i);
      }

      const context = await test.app.inject({
        method: "GET",
        url: `/v1/projects/${project.id}/size-change/context?size=${targetSize}`,
        headers: { cookie: project.cookie },
      });
      expect(context.statusCode).toBe(200);
      const contextBody = context.json<{
        targetVariantDocument: unknown;
        sourceVariantDocument: unknown;
        flaggedPageKeys: string[];
      }>();
      expect(contextBody.targetVariantDocument).toBeTruthy();
      expect(contextBody.sourceVariantDocument).toBeTruthy();

      const unadaptedSize = unadapted?.sizeKey ?? "a5";
      const notOffered = await test.app.inject({
        method: "POST",
        url: `/v1/projects/${project.id}/size-change`,
        headers: jsonHeaders(project.cookie),
        payload: { config: { ...baseConfig, size: unadaptedSize }, baseRevision: revision },
      });
      expect(notOffered.statusCode).toBe(400);

      for (const badConfig of [
        { ...baseConfig, size: targetSize, pageCount: baseConfig.pageCount + 2 },
        { ...baseConfig, size: targetSize, binding: "hardcover" },
        { ...baseConfig, size: targetSize, cover: "photo-wrap" },
      ]) {
        const bad = await test.app.inject({
          method: "POST",
          url: `/v1/projects/${project.id}/size-change`,
          headers: jsonHeaders(project.cookie),
          payload: { config: badConfig, baseRevision: revision },
        });
        expect(bad.statusCode).toBe(400);
      }

      const conflict = await test.app.inject({
        method: "POST",
        url: `/v1/projects/${project.id}/size-change`,
        headers: jsonHeaders(project.cookie),
        payload: { config: { ...baseConfig, size: targetSize }, baseRevision: revision - 1 },
      });
      expect(conflict.statusCode).toBe(409);

      const changed = await test.app.inject({
        method: "POST",
        url: `/v1/projects/${project.id}/size-change`,
        headers: jsonHeaders(project.cookie),
        payload: { config: { ...baseConfig, size: targetSize }, baseRevision: revision },
      });
      expect(changed.statusCode).toBe(200);
      const changedBody = changed.json<{
        document: PhotoBookDocument;
        revision: number;
        sizeChange: {
          mode: string;
          mappedTemplateElements: number;
          mappedCustomerElements: number;
        };
      }>();
      expect(changedBody.sizeChange.mode).toBe("template-variant");
      expect(changedBody.revision).toBe(revision + 1);
      expect(changedBody.sizeChange.mappedTemplateElements).toBeGreaterThan(0);
      expect(changedBody.sizeChange.mappedCustomerElements).toBeGreaterThanOrEqual(2);
      expect(changedBody.document.product.size).toBe(targetSize);
      const mappedSpread = changedBody.document.spreads[0]!;
      expect(
        mappedSpread.elements.find((element) => element.id === "customer-photo-1"),
      ).toMatchObject({
        photoId: "photo-1",
        crop: { x: 0.1, y: 0.2, w: 0.6, h: 0.5, zoom: 1.2, straighten: 2 },
        adjustments: { brightness: 0.1, contrast: 0.2 },
      });
      expect(
        mappedSpread.elements.find((element) => element.id === "customer-text-1"),
      ).toMatchObject({
        content: "Customer caption",
        style: { color: "#b91c1c" },
      });
      expect(changedBody.document.template?.id).toBe(templateId);

      const configured = await test.database.db.query.projectProductConfigs.findFirst({
        where: (table, { eq: equals }) => equals(table.projectId, project.id),
      });
      expect(configured?.sizeKey).toBe(targetSize);
      const events = await test.database.db
        .select()
        .from(productEvents)
        .where(eq(productEvents.projectId, project.id));
      const sizeEvent = events.find((event) => event.name === "size_changed");
      expect(sizeEvent).toBeTruthy();
      expect(sizeEvent?.properties).toMatchObject({
        fromSize: baseConfig.size,
        toSize: targetSize,
        mode: "template-variant",
        revision: revision + 1,
      });
      const activity = await test.database.db
        .select()
        .from(projectActivity)
        .where(eq(projectActivity.projectId, project.id));
      expect(activity.some((entry) => entry.type === "size_changed")).toBe(true);

      const nextContext = await test.app.inject({
        method: "GET",
        url: `/v1/projects/${project.id}/size-change/context?size=${secondTargetSize}`,
        headers: { cookie: project.cookie },
      });
      expect(nextContext.statusCode).toBe(200);
      const nextBody = nextContext.json<{
        sourceVariantDocument: unknown;
        targetVariantDocument: unknown;
      }>();
      if (!nextBody.sourceVariantDocument || !nextBody.targetVariantDocument) {
        throw new Error("Missing variant context for candidate test");
      }
      const targetConfig: ProductConfig = { ...baseConfig, size: secondTargetSize };
      const mapped = changeDocumentSize({
        projectDocument: changedBody.document,
        targetConfig,
        sourceVariantDocument: documentSchema.parse(nextBody.sourceVariantDocument),
        targetVariantDocument: documentSchema.parse(nextBody.targetVariantDocument),
        now: new Date().toISOString(),
      });
      expect(mapped.report.status).toBe("adapted");
      const candidate = structuredClone(mapped.document);
      candidate.milestones = [
        {
          id: "size-milestone",
          label: "Change size",
          step: 1,
          at: new Date().toISOString(),
        },
      ];
      const candidateResponse = await test.app.inject({
        method: "POST",
        url: `/v1/projects/${project.id}/size-change`,
        headers: jsonHeaders(project.cookie),
        payload: {
          config: targetConfig,
          document: candidate,
          baseRevision: changedBody.revision,
        },
      });
      expect(candidateResponse.statusCode).toBe(200);
      const candidateBody = candidateResponse.json<{
        document: PhotoBookDocument;
        revision: number;
      }>();
      expect(candidateBody.document.product.size).toBe(secondTargetSize);
      expect(candidateBody.document.milestones?.[0]?.id).toBe("size-milestone");

      const tampered = structuredClone(candidate);
      const firstSpread = tampered.spreads[0]!;
      const firstElement = firstSpread.elements[0]!;
      firstSpread.elements[0] = { ...firstElement, id: "tampered-element-id" };
      const rejectedCandidate = await test.app.inject({
        method: "POST",
        url: `/v1/projects/${project.id}/size-change`,
        headers: jsonHeaders(project.cookie),
        payload: {
          config: targetConfig,
          document: tampered,
          baseRevision: candidateBody.revision,
        },
      });
      expect(rejectedCandidate.statusCode).toBe(400);
    } finally {
      await test.close();
    }
  }, 120_000);

  it("keeps fresh starter projects at their configured page count and maps their first size change through variants", async () => {
    const test = await createTestApp();
    try {
      const config: ProductConfig = {
        size: "20x20",
        binding: "layflat",
        cover: "softcover",
        pageCount: 20,
      };
      const project = await createProject(test, "wanderlight-travel", config);
      const loaded = await test.app.inject({
        method: "GET",
        url: `/v1/projects/${project.id}/document`,
        headers: { cookie: project.cookie },
      });
      expect(loaded.statusCode).toBe(200);
      const savedDocument = documentSchema.parse(loaded.json<{ document: unknown }>().document);
      expect(savedDocument.product.pageCount).toBe(20);
      expect(savedDocument.spreads.reduce((total, spread) => total + spread.pages.length, 0)).toBe(
        20,
      );

      const options = await test.app.inject({
        method: "GET",
        url: `/v1/projects/${project.id}/size-change/options`,
        headers: { cookie: project.cookie },
      });
      expect(options.statusCode).toBe(200);
      const parsedOptions = options.json<{
        currentSize: string;
        pageCount: number;
        options: Array<{
          sizeKey: string;
          current: boolean;
          available: boolean;
          reason: string | null;
        }>;
      }>();
      expect(parsedOptions.currentSize).toBe("20x20");
      expect(parsedOptions.pageCount).toBe(20);
      const target = parsedOptions.options.find((option) => !option.current && option.available);
      if (!target) throw new Error("No available size for a fresh starter project");

      const context = await test.app.inject({
        method: "GET",
        url: `/v1/projects/${project.id}/size-change/context?size=${target.sizeKey}`,
        headers: { cookie: project.cookie },
      });
      expect(context.statusCode).toBe(200);
      const contextBody = context.json<{
        sourceVariantDocument: unknown;
        targetVariantDocument: unknown;
        targetVariantFlaggedPageKeys: string[];
      }>();
      expect(contextBody.sourceVariantDocument).toBeTruthy();
      expect(contextBody.targetVariantDocument).toBeTruthy();
      expect(Array.isArray(contextBody.targetVariantFlaggedPageKeys)).toBe(true);

      const changed = await test.app.inject({
        method: "POST",
        url: `/v1/projects/${project.id}/size-change`,
        headers: jsonHeaders(project.cookie),
        payload: {
          config: { ...config, size: target.sizeKey },
          baseRevision: 1,
        },
      });
      expect(changed.statusCode).toBe(200);
      const changedBody = changed.json<{
        document: PhotoBookDocument;
        revision: number;
        sizeChange: { mode: string; mappedTemplateElements: number; flaggedPageKeys: string[] };
      }>();
      expect(changedBody.sizeChange.mode).toBe("template-variant");
      expect(changedBody.sizeChange.mappedTemplateElements).toBeGreaterThan(0);
      expect(changedBody.document.product.size).toBe(target.sizeKey);
      expect(changedBody.document.product.pageCount).toBe(20);
      expect(
        changedBody.document.spreads.reduce((total, spread) => total + spread.pages.length, 0),
      ).toBe(20);
      expect(changedBody.revision).toBe(2);
    } finally {
      await test.close();
    }
  }, 120_000);

  it("uses geometric adaptation for legacy/custom template documents without variants", async () => {
    const test = await createTestApp();
    try {
      const config: ProductConfig = {
        size: "20x20",
        binding: "hardcover",
        cover: "photo-wrap",
        pageCount: 24,
      };
      const project = await createProject(test, "custom-blank-classic", config);
      const document = addCustomerContent(
        createStarterDocument({
          projectId: project.id,
          title: "Legacy custom book",
          config,
          photos: [],
          now: "2026-12-11T00:00:00.000Z",
        }),
        "photo-1",
      );
      const save = await test.app.inject({
        method: "PUT",
        url: `/v1/projects/${project.id}/document`,
        headers: { ...jsonHeaders(project.cookie), "if-match": "0" },
        payload: { document },
      });
      expect(save.statusCode).toBe(200);
      const { revision } = save.json<{ revision: number }>();

      const options = await test.app.inject({
        method: "GET",
        url: `/v1/projects/${project.id}/size-change/options`,
        headers: { cookie: project.cookie },
      });
      const target = options
        .json<{ options: Array<{ sizeKey: string; available: boolean; current: boolean }> }>()
        .options.find((option) => !option.current && option.available);
      expect(target).toBeTruthy();
      if (!target) throw new Error("No target size available for custom project");

      const changed = await test.app.inject({
        method: "POST",
        url: `/v1/projects/${project.id}/size-change`,
        headers: jsonHeaders(project.cookie),
        payload: { config: { ...config, size: target.sizeKey }, baseRevision: revision },
      });
      expect(changed.statusCode).toBe(200);
      const body = changed.json<{
        document: PhotoBookDocument;
        sizeChange: { mode: string; mappedCustomerElements: number };
      }>();
      expect(body.sizeChange.mode).toBe("geometric");
      expect(body.document.product.size).toBe(target.sizeKey);
      expect(body.sizeChange.mappedCustomerElements).toBeGreaterThanOrEqual(2);
      expect(
        body.document.spreads[0]?.elements.some((element) => element.id === "customer-text-1"),
      ).toBe(true);
      expect(
        body.document.spreads[0]?.elements.some((element) => element.id === "customer-photo-1"),
      ).toBe(true);
    } finally {
      await test.close();
    }
  }, 120_000);
});
