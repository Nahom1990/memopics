import { describe, expect, it } from "vitest";

import {
  coverGeometry,
  createStarterDocument,
  interiorGeometry,
  orderGate,
  preflight,
  summarisePreflight,
  textElement,
  photoElement,
  type PhotoBookDocument,
} from "./index";
import { seedProductRules as defaultProductRules, type ProductConfig } from "@photobook/projects";

const config: ProductConfig = {
  size: "20x20",
  binding: "hardcover",
  cover: "softcover",
  pageCount: 24,
};

function cleanDocument(): PhotoBookDocument {
  return createStarterDocument({
    projectId: "project-preflight",
    title: "A title on the cover",
    config,
    photos: Array.from({ length: 40 }, (_, index) => ({
      id: `photo-${index}`,
      width: index % 3 === 0 ? 3000 : 2400,
      height: index % 3 === 0 ? 2000 : 1600,
      dpi: 300,
    })),
    now: "2026-12-05T00:00:00.000Z",
  });
}

function codes(document: PhotoBookDocument, rules = defaultProductRules): string[] {
  return preflight(document, rules).map((issue) => issue.code);
}

function firstInteriorSpreadIndex(document: PhotoBookDocument): number {
  const index = document.spreads.findIndex(
    (spread) => !spread.pages.some((page) => page.endPaper) && spread.elements.length > 0,
  );
  return index >= 0 ? index : 0;
}

describe("preflight baseline", () => {
  it("passes a clean generated book", () => {
    const issues = preflight(cleanDocument());
    expect(issues.filter((issue) => issue.severity === "critical")).toHaveLength(0);
  });

  it("summarises by severity", () => {
    const summary = summarisePreflight([
      { severity: "critical" },
      { severity: "warning" },
      { severity: "warning" },
      { severity: "info" },
    ] as never);
    expect(summary).toEqual({ critical: 1, warning: 2, info: 1, total: 4 });
  });
});

describe("preflight rules", () => {
  it("flags an empty photo frame as critical", () => {
    const document = cleanDocument();
    const spread = document.spreads[firstInteriorSpreadIndex(document)]!;
    const frame = spread.elements.find((element) => element.type === "photo-frame");
    expect(frame).toBeDefined();
    if (frame?.type === "photo-frame") frame.photoId = null;
    const issues = preflight(document);
    expect(issues).toContainEqual(
      expect.objectContaining({ code: "empty-photo-frame", severity: "critical" }),
    );
  });

  it("flags a deleted photo as critical", () => {
    const document = cleanDocument();
    const spread = document.spreads[firstInteriorSpreadIndex(document)]!;
    const frame = spread.elements.find((element) => element.type === "photo-frame");
    if (frame?.type === "photo-frame" && frame.photoId) delete document.assets[frame.photoId];
    expect(codes(document)).toContain("missing-photo");
    expect(preflight(document).find((issue) => issue.code === "missing-photo")?.severity).toBe(
      "critical",
    );
  });

  it("flags low DPI as a warning and caution DPI as info", () => {
    function documentAtDpi(dpi: number): PhotoBookDocument {
      const document = cleanDocument();
      const spread = document.spreads[firstInteriorSpreadIndex(document)]!;
      const frame = spread.elements.find((element) => element.type === "photo-frame");
      if (!frame || frame.type !== "photo-frame" || !frame.photoId) {
        throw new Error("No frame");
      }
      const asset = document.assets[frame.photoId]!;
      asset.widthPx = Math.max(1, Math.round((frame.w / 25.4) * dpi));
      asset.heightPx = Math.max(1, Math.round((frame.h / 25.4) * dpi));
      return document;
    }
    expect(
      preflight(documentAtDpi(120)).some(
        (issue) => issue.code === "low-dpi" && issue.severity === "warning",
      ),
    ).toBe(true);
    expect(preflight(documentAtDpi(180)).some((issue) => issue.code === "caution-dpi")).toBe(true);
  });

  it("measures DPI against the full spread width for one frame across the fold", () => {
    const document = cleanDocument();
    const spread = document.spreads[firstInteriorSpreadIndex(document)]!;
    const geometry = interiorGeometry(document);
    const asset = document.assets[Object.keys(document.assets)[0]!]!;
    spread.elements = [
      photoElement({
        id: "wide-frame",
        photoId: asset.photoId,
        x: 0,
        y: 0,
        w: geometry.spreadWidthMm,
        h: geometry.spreadHeightMm,
      }),
    ];
    asset.widthPx = Math.round((geometry.pageWidthMm / 25.4) * 200);
    asset.heightPx = Math.round((geometry.spreadHeightMm / 25.4) * 200);
    const issue = preflight(document).find(
      (entry) => entry.elementId === "wide-frame" && entry.code === "low-dpi",
    );
    expect(issue).toBeDefined();
    expect(Number(issue?.meta?.dpi)).toBeLessThan(150);
  });

  it("flags repeated use of one photo", () => {
    const document = cleanDocument();
    const photoId = Object.keys(document.assets)[0]!;
    for (const spread of document.spreads) {
      for (const element of spread.elements) {
        if (element.type === "photo-frame") element.photoId = photoId;
      }
    }
    expect(codes(document)).toContain("duplicate-photo");
  });

  it("flags an empty interior page", () => {
    const document = cleanDocument();
    const spread = document.spreads[firstInteriorSpreadIndex(document)]!;
    spread.elements = [];
    expect(codes(document)).toContain("empty-page");
  });

  it("flags text outside the trim as critical and outside safe as warning", () => {
    const document = cleanDocument();
    const spread = document.spreads[firstInteriorSpreadIndex(document)]!;
    spread.elements.push(
      textElement({ id: "text-outside-trim", x: -30, y: 20, w: 30, h: 20, content: "Cut" }),
    );
    expect(
      preflight(document).find((issue) => issue.elementId === "text-outside-trim")?.severity,
    ).toBe("critical");

    const safeDocument = cleanDocument();
    const safeSpread = safeDocument.spreads[firstInteriorSpreadIndex(safeDocument)]!;
    safeSpread.elements.push(
      textElement({ id: "text-outside-safe", x: 1, y: 20, w: 10, h: 10, content: "Edge" }),
    );
    expect(
      preflight(safeDocument).find((issue) => issue.elementId === "text-outside-safe")?.code,
    ).toBe("text-outside-safe");
  });

  it("flags text below the readable minimum", () => {
    const document = cleanDocument();
    const spread = document.spreads[firstInteriorSpreadIndex(document)]!;
    const tiny = textElement({
      id: "tiny-text",
      x: 20,
      y: 20,
      w: 40,
      h: 10,
      content: "Tiny",
    });
    tiny.style.fontSizePt = 5;
    spread.elements.push(tiny);
    expect(codes(document)).toContain("text-too-small");
  });

  it("flags important text crossing the fold, but not body text", () => {
    const document = cleanDocument();
    const spread = document.spreads[firstInteriorSpreadIndex(document)]!;
    const geometry = interiorGeometry(document);
    const fold = geometry.spreadWidthMm / 2;
    const title = textElement({
      id: "fold-title",
      x: fold - 20,
      y: 30,
      w: 40,
      h: 20,
      content: "Across the fold",
    });
    title.style.textStyle = "title";
    spread.elements.push(title);
    const body = textElement({
      id: "fold-body",
      x: fold - 20,
      y: 60,
      w: 40,
      h: 20,
      content: "Body copy",
    });
    spread.elements.push(body);
    const issues = preflight(document);
    expect(
      issues.some(
        (issue) => issue.elementId === "fold-title" && issue.code === "text-crosses-fold",
      ),
    ).toBe(true);
    expect(
      issues.some((issue) => issue.elementId === "fold-body" && issue.code === "text-crosses-fold"),
    ).toBe(false);
  });

  it("flags faces crossing the fold only when the asset has face boxes", () => {
    const document = cleanDocument();
    const spread = document.spreads[firstInteriorSpreadIndex(document)]!;
    const geometry = interiorGeometry(document);
    const asset = document.assets[Object.keys(document.assets)[0]!]!;
    spread.elements = [
      photoElement({
        id: "spread-wide-frame",
        photoId: asset.photoId,
        x: 0,
        y: 0,
        w: geometry.spreadWidthMm,
        h: geometry.spreadHeightMm,
      }),
    ];
    asset.faceBoxes = null;
    expect(codes(document)).not.toContain("face-crosses-fold");
    asset.faceBoxes = [{ x: 0.4, y: 0.35, w: 0.2, h: 0.2 }];
    expect(codes(document)).toContain("face-crosses-fold");
  });

  it("flags a missing cover title", () => {
    const document = cleanDocument();
    document.cover.elements = document.cover.elements.filter(
      (element) => !(element.type === "text" && element.style.textStyle === "title"),
    );
    expect(codes(document)).toContain("missing-cover-title");
  });

  it("flags spine text that cannot fit the spine", () => {
    const document = cleanDocument();
    const geometry = coverGeometry(document);
    const spine = geometry.spineRect;
    document.cover.elements.push(
      textElement({
        id: "spine-text",
        x: spine.x + spine.width / 2 - 5,
        y: 40,
        w: 10,
        h: 10,
        content: "Spine",
      }),
    );
    expect(
      preflight(document, defaultProductRules, { minSpineTextWidthMm: 12 }).map(
        (issue) => issue.code,
      ),
    ).toContain("spine-text-too-narrow");
  });

  it("flags page counts that break the binding rules", () => {
    const document = cleanDocument();
    const spreads = document.spreads.slice(0, 1);
    document.spreads.splice(0, document.spreads.length, ...spreads);
    expect(codes(document)).toContain("product-below_min_pages");
  });

  it("flags a cover wrap larger than the printer sheet", () => {
    const rules = structuredClone(defaultProductRules);
    rules.equipment.push({
      key: "tiny-sheet",
      name: "Tiny sheet printer",
      kind: "sheet-fed",
      status: "in_service",
      maxWidthMm: 120,
      maxHeightMm: 120,
      minWidthMm: 0,
      minHeightMm: 0,
      marginMm: 0,
      borderless: true,
      rotationAllowed: true,
      duplex: false,
      paperMinGsm: null,
      paperMaxGsm: null,
      notes: "",
      costFactor: 1,
      sortOrder: 99,
    });
    for (const entry of rules.equipment) {
      if (entry.kind === "sheet-fed" && entry.key !== "tiny-sheet") entry.status = "retired";
    }
    const issues = preflight(cleanDocument(), rules);
    expect(issues.some((issue) => issue.code === "cover-wrap-too-large")).toBe(true);
  });

  it("keeps every issue clickable with a path", () => {
    const document = cleanDocument();
    document.cover.elements = [];
    const issues = preflight(document);
    expect(issues.length).toBeGreaterThan(0);
    for (const issue of issues) {
      expect(issue.path.length).toBeGreaterThan(0);
      expect(issue.remedy.length).toBeGreaterThan(0);
      expect(["critical", "warning", "info"]).toContain(issue.severity);
    }
  });
});

describe("order gate", () => {
  const critical = {
    id: "c",
    code: "critical",
    severity: "critical" as const,
    message: "Critical",
    remedy: "Fix it",
    path: "x",
    fixable: false,
  };
  const warning = {
    id: "w",
    code: "warning",
    severity: "warning" as const,
    message: "Warning",
    remedy: "Check it",
    path: "y",
    fixable: false,
  };
  const info = {
    id: "i",
    code: "info",
    severity: "info" as const,
    message: "Info",
    remedy: "Note",
    path: "z",
    fixable: false,
  };

  it("blocks on critical issues", () => {
    const gate = orderGate([critical, warning]);
    expect(gate.allowed).toBe(false);
    expect(gate.blockers).toHaveLength(1);
  });

  it("requires explicit acknowledgement for warnings", () => {
    const gate = orderGate([warning, info]);
    expect(gate.allowed).toBe(false);
    expect(gate.requiresConfirmation).toBe(true);
  });

  it("allows an acknowledged warning", () => {
    const gate = orderGate([warning, info], { acknowledgedWarningIds: ["w"] });
    expect(gate.allowed).toBe(true);
    expect(gate.acknowledgedWarnings).toHaveLength(1);
  });

  it("allows explicit order-anyway over warnings but never over criticals", () => {
    expect(orderGate([warning], { allowWarnings: true }).allowed).toBe(true);
    expect(orderGate([critical], { allowWarnings: true }).allowed).toBe(false);
  });

  it("ignores info for gating", () => {
    expect(orderGate([info]).allowed).toBe(true);
  });
});
