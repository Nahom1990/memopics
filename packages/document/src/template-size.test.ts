import { describe, expect, it } from "vitest";

import type { ProductConfig } from "@photobook/projects";
import { getProductRules } from "@photobook/projects";

import {
  applyCommand,
  changeDocumentSize,
  createTemplateDocument,
  createTemplateSizeVariant,
  documentPageKeys,
  ensureTemplateOriginIds,
  lockTemplateVariantPage,
  markTemplateVariantReviewed,
  readaptTemplateVariantPage,
  regenerateTemplateSizeVariant,
  templateVariantIsOffered,
  variantNeedsReview,
  variantOutOfDatePageKeys,
  type PhotoBookDocument,
  type PhotoFrameElement,
  type TextElement,
} from "./index";

const baseConfig: ProductConfig = {
  size: "20x20",
  binding: "hardcover",
  cover: "softcover",
  pageCount: 24,
};

const a5Config: ProductConfig = {
  size: "a5",
  binding: "hardcover",
  cover: "softcover",
  pageCount: 24,
};

function fixture(): PhotoBookDocument {
  const document = createTemplateDocument({
    templateId: "template-origin-test",
    name: "Origin test",
    config: baseConfig,
    now: "2026-12-15T00:00:00.000Z",
  });
  for (const spread of document.spreads) {
    spread.optional = false;
    spread.repeatable = false;
    spread.minRepeats = 0;
    spread.maxRepeats = 1;
  }
  return ensureTemplateOriginIds(document);
}

describe("template size variants", () => {
  it("stores status, page metadata, preserves locked pages and detects base changes", () => {
    const rules = getProductRules();
    const base = fixture();
    const variant = createTemplateSizeVariant(base, "a5", {
      rules,
      now: "2026-12-15T00:00:00.000Z",
    });
    expect(variant.sizeKey).toBe("a5");
    expect(variant.status).toBe("auto");
    expect(variant.document.product.size).toBe("a5");
    expect(Object.keys(variant.pages).sort()).toEqual([...documentPageKeys(base).values()].sort());
    const firstPageKey = [...documentPageKeys(base).values()][0]!;
    expect(variant.pages[firstPageKey]).toMatchObject({
      sourcePageKey: firstPageKey,
      adaptation: "auto",
    });
    expect(variant.pages[firstPageKey]?.report?.deterministic).toBe(true);

    expect(templateVariantIsOffered(variant, false)).toBe(false);
    expect(templateVariantIsOffered(variant, true)).toBe(true);
    expect(templateVariantIsOffered({ ...variant, status: "reviewed" }, false)).toBe(true);
    expect(templateVariantIsOffered({ ...variant, status: "custom" }, false)).toBe(true);
    expect(templateVariantIsOffered({ ...variant, status: "unavailable" }, true)).toBe(false);

    const interior = variant.document.spreads[0]!;
    const interiorKey = documentPageKeys(variant.document).get(interior.pages[0]!.id)!;
    const locked = lockTemplateVariantPage(variant, interiorKey, true, "2026-12-15T01:00:00.000Z");
    expect(locked.status).toBe("custom");
    expect(locked.pages[interiorKey]?.adaptation).toBe("locked");
    const edited = structuredClone(locked.document);
    const editedFrame = edited.spreads[0]!.elements.find(
      (element) => element.type === "photo-frame",
    ) as PhotoFrameElement;
    editedFrame.x = 42;
    const custom = { ...locked, document: edited };

    const regenerated = regenerateTemplateSizeVariant(base, custom, "a5", {
      rules,
      now: "2026-12-15T02:00:00.000Z",
    });
    expect(regenerated.status).toBe("custom");
    expect(regenerated.pages[interiorKey]?.adaptation).toBe("locked");
    const regeneratedFrame = regenerated.document.spreads[0]!.elements.find(
      (element) => element.id === editedFrame.id,
    );
    expect(regeneratedFrame?.x).toBeCloseTo(42, 5);

    const readapted = readaptTemplateVariantPage(base, custom, interiorKey, {
      rules,
      now: "2026-12-15T03:00:00.000Z",
    });
    expect(readapted.status).toBe("auto");
    expect(readapted.pages[interiorKey]?.adaptation).toBe("auto");
    expect(
      readapted.document.spreads[0]!.elements.find((element) => element.id === editedFrame.id)?.x,
    ).not.toBeCloseTo(42, 5);

    const reviewed = markTemplateVariantReviewed(custom, base, {
      rules,
      now: "2026-12-15T04:00:00.000Z",
    });
    expect(reviewed.status).toBe("reviewed");
    expect(variantOutOfDatePageKeys(base, reviewed, rules)).toEqual([]);
    expect(variantNeedsReview(base, reviewed, rules)).toBe(false);

    const modifiedBase = structuredClone(base);
    const baseText = modifiedBase.spreads[0]!.elements.find(
      (element) => element.type === "text",
    ) as TextElement;
    baseText.content = "Changed authored caption";
    expect(variantOutOfDatePageKeys(modifiedBase, reviewed, rules)).toContain(interiorKey);
    expect(variantNeedsReview(modifiedBase, reviewed, rules)).toBe(true);
    const rereviewed = markTemplateVariantReviewed(reviewed, modifiedBase, { rules });
    expect(variantOutOfDatePageKeys(modifiedBase, rereviewed, rules)).toEqual([]);
    expect(variantNeedsReview(modifiedBase, rereviewed, rules)).toBe(false);
  });

  it("merges partial resize behaviour controls and clears them with null", () => {
    const document = fixture();
    const photo = document.spreads[0]!.elements.find((element) => element.type === "photo-frame")!;
    const updated = applyCommand(document, {
      type: "set-element-resize-constraints",
      elementIds: [photo.id],
      constraints: {
        anchor: "start",
        allowRelayout: false,
        minWidthMm: 35,
      },
    }).document;
    const merged = updated.spreads[0]!.elements.find((element) => element.id === photo.id)!;
    expect(merged.resizeConstraints).toMatchObject({
      anchor: "start",
      allowRelayout: false,
      allowScale: true,
      minWidthMm: 35,
    });
    expect(
      document.spreads[0]!.elements.find((element) => element.id === photo.id)?.resizeConstraints,
    ).not.toMatchObject({ anchor: "start" });

    const cleared = applyCommand(updated, {
      type: "set-element-resize-constraints",
      elementIds: [photo.id],
      constraints: null,
    }).document;
    expect(
      cleared.spreads[0]!.elements.find((element) => element.id === photo.id)?.resizeConstraints,
    ).toBeUndefined();
  });
});

describe("size change mapping", () => {
  it("maps template origins while preserving customer content, duplicates, crops and resize behaviour", () => {
    const rules = getProductRules();
    const base = fixture();
    const targetVariant = createTemplateSizeVariant(base, "a5", { rules });
    const document = structuredClone(base);
    const spread = document.spreads[0]!;
    const templatePhoto = spread.elements.find(
      (element) => element.type === "photo-frame",
    ) as PhotoFrameElement;
    templatePhoto.photoId = "p1";
    templatePhoto.crop = {
      ...templatePhoto.crop,
      x: 0.1,
      y: 0.2,
      w: 0.6,
      h: 0.5,
      zoom: 1.4,
      panX: 0.25,
      panY: 0.7,
      straighten: 3,
    };
    templatePhoto.adjustments = { ...templatePhoto.adjustments, brightness: 0.2, contrast: 0.3 };
    templatePhoto.border = { widthMm: 1.5, color: "#fef3c7" };
    templatePhoto.shadow = !templatePhoto.shadow;
    templatePhoto.resizeConstraints = {
      ...templatePhoto.resizeConstraints,
      anchor: "start",
      allowScale: true,
      allowRelayout: false,
      preserveAspectRatio: true,
    };

    const templateText = spread.elements.find((element) => element.type === "text") as TextElement;
    templateText.content = "Customer edited title";
    templateText.style = { ...templateText.style, color: "#b91c1c", weight: 800 };
    const duplicate = structuredClone(templateText);
    duplicate.id = "duplicate-template-text";
    duplicate.content = "Duplicated caption";
    duplicate.x += 30;
    duplicate.y += 12;
    duplicate.z = spread.elements.length;
    const customerText = structuredClone(templateText);
    customerText.id = "customer-added-text";
    customerText.content = "New customer caption";
    customerText.x = 18;
    customerText.y = 160;
    customerText.z = spread.elements.length + 1;
    delete (customerText as Partial<TextElement>).templateElementId;
    delete (customerText as Partial<TextElement>).slotId;
    delete (customerText as Partial<TextElement>).templateSlot;
    delete (customerText as Partial<TextElement>).templateTextSlot;
    const customerPhoto = structuredClone(templatePhoto);
    customerPhoto.id = "customer-added-photo";
    customerPhoto.x = 20;
    customerPhoto.y = 90;
    customerPhoto.w = 48;
    customerPhoto.h = 36;
    customerPhoto.z = spread.elements.length + 2;
    delete (customerPhoto as Partial<PhotoFrameElement>).templateElementId;
    delete (customerPhoto as Partial<PhotoFrameElement>).slotId;
    delete (customerPhoto as Partial<PhotoFrameElement>).templateSlot;
    delete (customerPhoto as Partial<PhotoFrameElement>).templatePhotoSlot;
    spread.elements.push(duplicate, customerText, customerPhoto);

    const result = changeDocumentSize({
      projectDocument: document,
      targetConfig: a5Config,
      rules,
      sourceVariantDocument: base,
      targetVariantDocument: targetVariant.document,
      targetVariantFlaggedPageKeys: [documentPageKeys(base).values().next().value!],
      now: "2026-12-15T05:00:00.000Z",
    });
    expect(result.mode).toBe("template-variant");
    expect(result.document.product.size).toBe("a5");
    expect(result.mappedTemplateElements).toBeGreaterThanOrEqual(2);
    expect(result.mappedCustomerElements).toBeGreaterThanOrEqual(3);
    expect(result.flaggedPages).toBe(1);
    const mappedSpread = result.document.spreads[0]!;
    const mappedPhoto = mappedSpread.elements.find(
      (element) => element.id === templatePhoto.id,
    ) as PhotoFrameElement;
    expect(mappedPhoto.photoId).toBe("p1");
    expect(mappedPhoto.crop).toMatchObject({
      x: 0.1,
      y: 0.2,
      w: 0.6,
      h: 0.5,
      zoom: 1.4,
      straighten: 3,
    });
    expect(mappedPhoto.adjustments).toMatchObject({ brightness: 0.2, contrast: 0.3 });
    expect(mappedPhoto.border).toEqual({ widthMm: 1.5, color: "#fef3c7" });
    expect(mappedPhoto.resizeConstraints).toMatchObject({
      anchor: "start",
      allowRelayout: false,
      preserveAspectRatio: true,
    });
    expect(mappedPhoto.shadow).toBe(templatePhoto.shadow);
    const mappedText = mappedSpread.elements.find(
      (element) => element.id === templateText.id,
    ) as TextElement;
    expect(mappedText.content).toBe("Customer edited title");
    expect(mappedText.style).toMatchObject({ color: "#b91c1c", weight: 800 });
    const mappedCustomerText = mappedSpread.elements.find(
      (element) => element.id === "customer-added-text",
    ) as TextElement;
    expect(mappedCustomerText.content).toBe("New customer caption");
    expect(mappedCustomerText.style.color).toBe("#b91c1c");
    const mappedCustomerPhoto = mappedSpread.elements.find(
      (element) => element.id === "customer-added-photo",
    ) as PhotoFrameElement;
    expect(mappedCustomerPhoto.photoId).toBe("p1");
    expect(mappedCustomerPhoto.crop).toEqual(
      document.spreads[0]!.elements.find((element) => element.id === "customer-added-photo")!
        .type === "photo-frame"
        ? (
            document.spreads[0]!.elements.find(
              (element) => element.id === "customer-added-photo",
            ) as PhotoFrameElement
          ).crop
        : undefined,
    );
    const mappedDuplicate = mappedSpread.elements.find(
      (element) => element.id === "duplicate-template-text",
    )!;
    expect(mappedDuplicate.x).not.toBeCloseTo(mappedText.x, 2);
    expect(mappedSpread.elements.filter((element) => element.id === mappedText.id)).toHaveLength(1);
    expect(document.product.size).toBe("20x20");
  });

  it("falls back to geometric adaptation for legacy documents without template origins", () => {
    const rules = getProductRules();
    const document = fixture();
    delete document.template;
    for (const spread of [document.cover, ...document.spreads]) {
      for (const element of spread.elements) {
        delete element.templateElementId;
        delete element.slotId;
      }
      for (const page of spread.pages) delete page.sourcePageKey;
    }
    const result = changeDocumentSize({
      projectDocument: document,
      targetConfig: a5Config,
      rules,
    });
    expect(result.mode).toBe("geometric");
    expect(result.mappedTemplateElements).toBe(0);
    expect(result.mappedCustomerElements).toBeGreaterThan(0);
    expect(result.document.product.size).toBe("a5");
    const originalPhoto = document.spreads[0]!.elements.find(
      (element) => element.type === "photo-frame",
    ) as PhotoFrameElement;
    const mappedPhoto = result.document.spreads[0]!.elements.find(
      (element) => element.id === originalPhoto.id,
    ) as PhotoFrameElement;
    expect(mappedPhoto.photoId).toBe(originalPhoto.photoId);
    expect(mappedPhoto.crop).toEqual(originalPhoto.crop);
  });
});
