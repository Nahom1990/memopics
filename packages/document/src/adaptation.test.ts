import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";
import fc from "fast-check";

import { getProductRules, type ProductConfig } from "@photobook/projects";

import {
  adaptationSampleDocument,
  adaptationSampleDocument as baseDocument,
} from "./adaptation-fixtures";
import {
  adaptDocument,
  adaptDocumentToConfig,
  adaptPhotoCrop,
  coverGeometry,
  CURRENT_DOCUMENT_VERSION,
  documentSchema,
  migrateDocument,
  photoElement,
  productFromConfig,
  textElement,
  type PhotoBookDocument,
  type Product,
} from "./index";

function targetFor(config: ProductConfig, mutate?: (target: Product) => void): Product {
  const target = productFromConfig(config);
  mutate?.(target);
  return target;
}

describe("document adaptation tiers", () => {
  it("uses the uniform tier for equal aspect ratios and preserves physical margins and typography scaling", () => {
    const document = baseDocument();
    const snapshot = structuredClone(document);
    const result = adaptDocumentToConfig(document, {
      size: "27x27",
      binding: "hardcover",
      cover: "softcover",
      pageCount: 4,
    });
    expect(result.report.status).toBe("adapted");
    expect(result.report.tier).toBe("uniform");
    expect(result.report.metrics.uniformScale).toBeCloseTo(
      Math.min(result.report.metrics.scaleX, result.report.metrics.scaleY),
      4,
    );
    expect(result.report.metrics.scaleX).not.toBeCloseTo(result.report.metrics.scaleY, 4);
    expect(result.report.source).toMatchObject({ key: "20x20", trimWidthMm: 200 });
    expect(result.report.target).toMatchObject({ key: "27x27", trimWidthMm: 270 });
    expect(result.document.product).toMatchObject({
      size: "27x27",
      trimWidthMm: 270,
      trimHeightMm: 270,
      safeMm: 5,
    });
    expect(document).toEqual(snapshot);

    const caption = result.document.spreads[0]!.elements.find(
      (element) => element.id === "caption",
    );
    expect(caption?.type).toBe("text");
    if (caption?.type === "text") {
      expect(caption.style.fontSizePt).toBeCloseTo(12 * result.report.metrics.uniformScale!, 1);
      expect(caption.style.letterSpacingPt).toBeCloseTo(
        0.5 * result.report.metrics.uniformScale!,
        2,
      );
    }
    // Physical safe margin remains 5 mm from the trim edge on both axes.
    const firstFrame = result.document.spreads[0]!.elements.find(
      (element) => element.id === "photo-left",
    );
    expect(firstFrame?.x).toBeCloseTo(5, 1);
    expect(result.report.quality.score).toBeGreaterThanOrEqual(90);
    expect(documentSchema.safeParse(result.document).success).toBe(true);
  });

  it("uses the constraint tier for aspect mismatch without hard-coded limits", () => {
    const document = baseDocument();
    const result = adaptDocumentToConfig(document, {
      size: "a5",
      binding: "hardcover",
      cover: "softcover",
      pageCount: 4,
    });
    expect(result.report.tier).toBe("constraint");
    expect(result.report.metrics.scaleX).not.toBeCloseTo(result.report.metrics.scaleY, 2);
    expect(result.report.metrics.uniformScale).toBeNull();
    expect(result.report.metrics.scaleX).toBeCloseTo((296 - 10) / (400 - 10), 3);
    expect(result.report.metrics.scaleY).toBeCloseTo((210 - 10) / (200 - 10), 3);
    expect(result.report.metrics.safeMarginMm).toBe(5);
    expect(result.report.metrics.marginDeltaMm).toBe(0);
    const caption = result.document.spreads[0]!.elements.find(
      (element) => element.id === "caption",
    );
    expect(caption?.type).toBe("text");
    if (caption?.type === "text") {
      expect(caption.style.fontSizePt).toBeCloseTo(12 * result.report.metrics.typographyScale, 1);
    }
    const textReport = result.report.elements.find((entry) => entry.elementId === "caption");
    expect(textReport).toMatchObject({ action: "scaled", constraintsSatisfied: true });
  });

  it("escalates to the layout library relayout tier when constraints cannot fit", () => {
    const document = baseDocument();
    const first = document.spreads[0]!;
    const right = first.elements.find((element) => element.id === "photo-right");
    expect(right).toBeDefined();
    if (right) {
      right.x = 300;
      right.y = 20;
      right.w = 80;
      right.h = 100;
      right.resizeConstraints = {
        minWidthMm: 140,
        preserveAspectRatio: false,
        allowScale: true,
        allowRelayout: true,
        anchor: "center",
      };
    }
    first.layoutId = "spread-2-1";
    const result = adaptDocumentToConfig(
      document,
      { size: "a5", binding: "hardcover", cover: "softcover", pageCount: 4 },
      { layoutId: "spread-2-1" },
    );
    expect(result.report.tier).toBe("relayout");
    expect(result.report.selectedLayoutIds).toContain("spread-2-1");
    expect(result.report.issues.some((issue) => issue.code === "relayout-applied")).toBe(true);
    expect(result.document.spreads[0]?.layoutId).toBe("spread-2-1");
    const rightAdapted = result.document.spreads[0]!.elements.find(
      (element) => element.id === right?.id,
    );
    expect(rightAdapted?.w).toBeGreaterThanOrEqual(139.9);
    expect(rightAdapted!.x + rightAdapted!.w).toBeLessThanOrEqual(296 + 3 + 0.1);
    const reportEntry = result.report.elements.find((entry) => entry.elementId === right?.id);
    expect(reportEntry?.action).toBe("relaid-out");
  });

  it("keeps a spread-wide frame as one element across the new fold", () => {
    const document = baseDocument();
    const wide = photoElement({
      id: "wide-frame",
      photoId: "p3",
      x: 70,
      y: 60,
      w: 260,
      h: 55,
      z: 5,
    });
    document.spreads[0]!.elements.push(wide);
    const result = adaptDocumentToConfig(document, {
      size: "28x20",
      binding: "hardcover",
      cover: "softcover",
      pageCount: 4,
    });
    expect(result.report.status).toBe("adapted");
    expect(result.report.metrics.spreadWideFrames).toBe(1);
    const all = [result.document.cover, ...result.document.spreads].flatMap((spread) =>
      spread.elements.filter((element) => element.id === "wide-frame"),
    );
    expect(all).toHaveLength(1);
    const adapted = result.document.spreads[0]!.elements.find(
      (element) => element.id === "wide-frame",
    )!;
    const fold = (280 * 2) / 2;
    expect(adapted.x).toBeLessThan(fold);
    expect(adapted.x + adapted.w).toBeGreaterThan(fold);
    expect(result.report.issues.some((issue) => issue.code === "spread-wide-frame-preserved")).toBe(
      true,
    );
  });

  it("rejects binding page-model changes and page-count changes without mutating input", () => {
    const document = baseDocument();
    const snapshot = structuredClone(document);
    const wireo = adaptDocumentToConfig(document, {
      size: "20x20",
      binding: "wireo",
      cover: "softcover",
      pageCount: 4,
    });
    expect(wireo.report.status).toBe("rejected");
    expect(wireo.report.tier).toBeNull();
    expect(wireo.report.issues[0]?.code).toBe("binding-page-model-mismatch");
    expect(wireo.document).toEqual(snapshot);
    const pageCount = adaptDocumentToConfig(document, {
      size: "20x20",
      binding: "hardcover",
      cover: "softcover",
      pageCount: 8,
    });
    expect(pageCount.report.status).toBe("rejected");
    expect(pageCount.report.issues[0]?.code).toBe("page-count-mismatch");
    expect(document).toEqual(snapshot);
  });
});

describe("photo crop adaptation and face safety", () => {
  it("keeps a face that was visible in the source frame inside a changed target frame", () => {
    const document = baseDocument();
    const result = adaptDocumentToConfig(document, {
      size: "a5",
      binding: "hardcover",
      cover: "softcover",
      pageCount: 4,
    });
    const original = document.spreads[0]!.elements.find((element) => element.id === "photo-left")!;
    const adapted = result.document.spreads[0]!.elements.find(
      (element) => element.id === original.id,
    )!;
    expect(adapted.type).toBe("photo-frame");
    if (adapted.type === "photo-frame") {
      expect(adapted.crop.zoom).toBe(1);
      const ratio = adapted.w / adapted.h / (1600 / 1200);
      expect(adapted.crop.w / adapted.crop.h).toBeCloseTo(ratio, 2);
      expect(adapted.crop.x).toBeLessThan(0.1);
    }
    const elementReport = result.report.elements.find((entry) => entry.elementId === original.id);
    expect(elementReport).toMatchObject({
      cropAdjusted: true,
      faceSafe: true,
    });
    expect(result.report.metrics.faceCount).toBeGreaterThan(0);
    expect(result.report.metrics.faceSafeCount).toBe(result.report.metrics.faceCount);
    expect(result.report.issues.some((issue) => issue.code === "face-crop-risk")).toBe(false);
  });

  it("leaves an intentionally cropped-out face alone and is deterministic", () => {
    const input = {
      crop: {
        x: 0,
        y: 0,
        w: 0.5,
        h: 1,
        zoom: 1,
        panX: 0.5,
        panY: 0.5,
        straighten: 0,
        flipX: false,
        flipY: false,
      },
      imageWidthPx: 1200,
      imageHeightPx: 1600,
      sourceFrameWidthMm: 90,
      sourceFrameHeightMm: 120,
      targetFrameWidthMm: 60,
      targetFrameHeightMm: 120,
      faceBoxes: [{ x: 0.8, y: 0.3, w: 0.1, h: 0.2 }],
    };
    const first = adaptPhotoCrop(input);
    const second = adaptPhotoCrop(input);
    expect(first).toEqual(second);
    expect(first.adjusted).toBe(false);
    expect(first.faceCount).toBe(0);
  });

  it("adapts a non-face crop only when needed and never returns an empty crop", () => {
    const result = adaptPhotoCrop({
      crop: {
        x: 0,
        y: 0,
        w: 1,
        h: 1,
        zoom: 1,
        panX: 0.5,
        panY: 0.5,
        straighten: 0,
        flipX: false,
        flipY: false,
      },
      imageWidthPx: 1200,
      imageHeightPx: 1600,
      sourceFrameWidthMm: 100,
      sourceFrameHeightMm: 100,
      targetFrameWidthMm: 100,
      targetFrameHeightMm: 100,
    });
    expect(result.crop).toMatchObject({ x: 0, y: 0, w: 1, h: 1, zoom: 1 });
    expect(result.issues).toEqual([]);
  });
});

describe("cover spine adaptation", () => {
  function documentWithSpineLabel(): PhotoBookDocument {
    const document = baseDocument();
    const geometry = coverGeometry(document);
    document.cover.elements.push(
      textElement({
        id: "spine-label",
        content: "Spine title",
        x: geometry.spineRect.x,
        y: geometry.spineRect.y + 20,
        w: geometry.spineRect.width,
        h: 80,
        rotation: 90,
        z: 9,
      }),
    );
    return documentSchema.parse(document) as PhotoBookDocument;
  }

  it("remaps cover zones when the target spine width changes", () => {
    const document = documentWithSpineLabel();
    const sourceGeometry = coverGeometry(document);
    const sourceTitle = document.cover.elements.find(
      (element) => element.type === "text" && element.id !== "spine-label",
    );
    const target = targetFor(
      { size: "27x27", binding: "hardcover", cover: "softcover", pageCount: 4 },
      (value) => {
        value.spineWidthMm = 26;
      },
    );
    const result = adaptDocument(document, target);
    expect(result.report.status).toBe("adapted");
    expect(result.report.metrics.spineDeltaMm).toBeCloseTo(16, 2);
    expect(result.document.product.spineWidthMm).toBe(26);
    expect(result.document.cover.spineWidthMm).toBe(26);
    const geometry = coverGeometry(result.document);
    expect(geometry.spineWidthMm).toBe(26);
    const label = result.document.cover.elements.find((element) => element.id === "spine-label")!;
    expect(label.w).toBeGreaterThan(0);
    expect(label.w).toBeLessThanOrEqual(26 + 0.1);
    expect(label.x + label.w / 2).toBeGreaterThanOrEqual(geometry.spineRect.x - 0.1);
    expect(label.x + label.w / 2).toBeLessThanOrEqual(
      geometry.spineRect.x + geometry.spineRect.width + 0.1,
    );
    expect(label.rotation).toBe(90);
    expect(result.report.issues.some((issue) => issue.code === "cover-spine-adapted")).toBe(true);
    const adaptedTitle = result.document.cover.elements.find(
      (element) => element.id === sourceTitle?.id,
    )!;
    expect(adaptedTitle.x).toBeGreaterThan(sourceTitle!.x);
    expect(adaptedTitle.x).toBeGreaterThanOrEqual(geometry.frontRect.x - 20);
    expect(adaptedTitle.x + adaptedTitle.w).toBeLessThanOrEqual(geometry.widthMm + 0.1);
    expect(sourceGeometry.spineWidthMm).toBe(10);
    expect(
      result.report.elements.some((entry) => entry.spreadId === result.document.cover.id),
    ).toBe(true);
  });

  it("relocates spine-only content and warns when target spine collapses to zero", () => {
    const document = documentWithSpineLabel();
    const target = targetFor(
      { size: "20x20", binding: "hardcover", cover: "softcover", pageCount: 4 },
      (value) => {
        value.spineWidthMm = 0;
      },
    );
    const result = adaptDocument(document, target);
    expect(result.report.status).toBe("adapted");
    expect(result.document.cover.spineWidthMm).toBe(0);
    const label = result.document.cover.elements.find((element) => element.id === "spine-label")!;
    expect(label.w).toBeGreaterThan(0);
    expect(label.x).toBeGreaterThan(0);
    const issue = result.report.issues.find(
      (entry) => entry.code === "cover-spine-element-relocated",
    );
    expect(issue?.severity).toBe("warning");
    expect(issue?.message).toContain("no spine");
  });
});

describe("resize constraint schema and migration", () => {
  it("migrates v3 documents and fills per-element resize constraints", () => {
    const document = baseDocument();
    const legacy = JSON.parse(JSON.stringify(document)) as Record<string, unknown>;
    legacy.schemaVersion = 3;
    for (const spread of [
      legacy.cover as Record<string, unknown>,
      ...(legacy.spreads as Record<string, unknown>[]),
    ]) {
      for (const element of spread.elements as Record<string, unknown>[]) {
        delete element.resizeConstraints;
      }
    }
    const migrated = migrateDocument(legacy);
    expect(migrated.schemaVersion).toBe(CURRENT_DOCUMENT_VERSION);
    for (const spread of [migrated.cover, ...migrated.spreads]) {
      for (const element of spread.elements) {
        expect(element.resizeConstraints).toMatchObject({
          allowScale: true,
          allowRelayout: true,
          anchor: "center",
        });
        expect(element.resizeConstraints?.preserveAspectRatio).toBe(element.type !== "photo-frame");
      }
    }
  });

  it("validates resize constraints and preserves explicit values through migration", () => {
    const document = baseDocument();
    const photo = document.spreads[0]!.elements.find((element) => element.type === "photo-frame")!;
    photo.resizeConstraints = {
      minWidthMm: 30,
      maxWidthMm: 300,
      preserveAspectRatio: true,
      allowScale: true,
      allowRelayout: false,
      anchor: "start",
    };
    const legacy = JSON.parse(JSON.stringify(document)) as Record<string, unknown>;
    legacy.schemaVersion = 3;
    const migrated = migrateDocument(legacy);
    const migratedPhoto = migrated.spreads[0]!.elements.find((element) => element.id === photo.id)!;
    expect(migratedPhoto.resizeConstraints).toEqual(photo.resizeConstraints);
    expect(
      documentSchema.safeParse({
        ...document,
        spreads: [
          {
            ...document.spreads[0],
            elements: [{ ...photo, resizeConstraints: { minWidthMm: -1 } }],
          },
          ...document.spreads.slice(1),
        ],
      }).success,
    ).toBe(false);
  });
});

describe("deterministic adaptation properties", () => {
  it("is deterministic for arbitrary target trim sizes and always returns valid positive geometry", () => {
    const widthArb = fc.integer({ min: 100, max: 420 });
    const heightArb = fc.integer({ min: 100, max: 420 });
    fc.assert(
      fc.property(widthArb, heightArb, (width, height) => {
        const document = baseDocument();
        const snapshot = structuredClone(document);
        const target = productFromConfig({
          size: "20x20",
          binding: "hardcover",
          cover: "softcover",
          pageCount: 4,
        });
        target.size = "dynamic";
        target.sizeLabel = `Dynamic ${width}×${height}`;
        target.trimWidthMm = width;
        target.trimHeightMm = height;
        const first = adaptDocument(document, target);
        const second = adaptDocument(document, target);
        expect(first.document).toEqual(second.document);
        expect(first.report).toEqual(second.report);
        expect(document).toEqual(snapshot);
        expect(first.report.status).toBe("adapted");
        expect(first.report.deterministic).toBe(true);
        expect(first.report.quality.score).toBeGreaterThanOrEqual(0);
        expect(first.report.quality.score).toBeLessThanOrEqual(100);
        expect(documentSchema.safeParse(first.document).success).toBe(true);
        for (const spread of [first.document.cover, ...first.document.spreads]) {
          for (const element of spread.elements) {
            expect(Number.isFinite(element.x)).toBe(true);
            expect(Number.isFinite(element.y)).toBe(true);
            expect(element.w).toBeGreaterThan(0);
            expect(element.h).toBeGreaterThan(0);
            expect(Number.isFinite(element.x + element.w)).toBe(true);
            expect(Number.isFinite(element.y + element.h)).toBe(true);
          }
        }
        const maxError = first.report.issues.filter((issue) => issue.severity === "error").length;
        expect(maxError).toBe(0);
      }),
      { numRuns: 24 },
    );
  });

  it("keeps every visible required face safe or reports the risk for enabled catalog sizes", () => {
    const enabledSizes = getProductRules().sizes.filter((size) => size.enabled);
    fc.assert(
      fc.property(fc.constantFrom(...enabledSizes), (size) => {
        const target = targetFor(
          { size: size.key, binding: "hardcover", cover: "softcover", pageCount: 4 },
          (value) => {
            value.size = size.key;
            value.trimWidthMm = size.trimWidthMm;
            value.trimHeightMm = size.trimHeightMm;
            value.safeMm = size.safeMm;
            value.bleedMm = size.bleedMm;
            value.gutterMm = size.gutterSafeMm.hardcover ?? size.gutterMm;
          },
        );
        const result = adaptDocument(baseDocument(), target);
        expect(result.report.status).toBe("adapted");
        const reports = result.report.elements.filter((entry) => entry.faceSafe !== null);
        for (const entry of reports) {
          if (entry.faceSafe === false) {
            expect(entry.issues.some((issue) => issue.code === "face-crop-risk")).toBe(true);
          } else {
            expect(entry.issues.some((issue) => issue.code === "face-crop-risk")).toBe(false);
          }
        }
        expect(result.report.metrics.faceSafeCount).toBeLessThanOrEqual(
          result.report.metrics.faceCount,
        );
        expect(result.report.metrics.faceSafeCount).toBeGreaterThanOrEqual(0);
      }),
      { numRuns: 30 },
    );
  });
});

describe("adaptation golden snapshots", () => {
  it("matches the checked-in adapted documents and reports", () => {
    const fixture = JSON.parse(
      readFileSync(new URL("./__fixtures__/adaptation/goldens.json", import.meta.url), "utf8"),
    ) as {
      version: number;
      scenarios: Record<string, { document: PhotoBookDocument; report: unknown }>;
    };
    expect(fixture.version).toBe(1);
    const config = (size: string): ProductConfig => ({
      size,
      binding: "hardcover",
      cover: "softcover",
      pageCount: 4,
    });

    const uniform = adaptDocumentToConfig(adaptationSampleDocument(), config("27x27"));
    expect({ document: uniform.document, report: uniform.report }).toEqual(
      fixture.scenarios["uniform-27x27"],
    );

    const constraint = adaptDocumentToConfig(adaptationSampleDocument(), config("a5"));
    expect({ document: constraint.document, report: constraint.report }).toEqual(
      fixture.scenarios["constraint-a5"],
    );

    const relayoutSource = adaptationSampleDocument();
    const right = relayoutSource.spreads[0]!.elements.find(
      (element) => element.id === "photo-right",
    )!;
    right.x = 300;
    right.y = 20;
    right.w = 80;
    right.h = 100;
    right.resizeConstraints = {
      minWidthMm: 140,
      preserveAspectRatio: false,
      allowScale: true,
      allowRelayout: true,
      anchor: "center",
    };
    relayoutSource.spreads[0]!.layoutId = "spread-2-1";
    const relayout = adaptDocumentToConfig(relayoutSource, config("a5"), {
      layoutId: "spread-2-1",
    });
    expect({ document: relayout.document, report: relayout.report }).toEqual(
      fixture.scenarios["relayout-a5"],
    );

    const spineTarget = productFromConfig(config("27x27"));
    spineTarget.spineWidthMm = 26;
    const spine = adaptDocument(adaptationSampleDocument(), spineTarget);
    expect({ document: spine.document, report: spine.report }).toEqual(
      fixture.scenarios["cover-spine-26mm"],
    );
  });
});
