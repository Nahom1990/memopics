import { describe, expect, it } from "vitest";

import {
  backgroundPatterns,
  layoutById,
  layoutPhotoCounts,
  layouts,
  layoutsFor,
  patternDataUrl,
  stickerById,
  stickerDataUrl,
  stickers,
} from "./index";

describe("layout library", () => {
  it("ships the required number of tagged layouts", () => {
    expect(layouts.filter((layout) => layout.kind === "one-page")).toHaveLength(40);
    expect(layouts.filter((layout) => layout.kind === "spread")).toHaveLength(46);
    expect(layouts.filter((layout) => layout.kind === "cover")).toHaveLength(12);
    expect(new Set(layouts.map((layout) => layout.id)).size).toBe(layouts.length);
  });

  it("keeps every frame inside the printable area", () => {
    for (const layout of layouts) {
      expect(layout.frames.length).toBeGreaterThan(0);
      for (const frame of layout.frames) {
        expect(frame.x).toBeGreaterThanOrEqual(0);
        expect(frame.y).toBeGreaterThanOrEqual(0);
        expect(frame.x + frame.w).toBeLessThanOrEqual(1.0001);
        expect(frame.y + frame.h).toBeLessThanOrEqual(1.0001);
        expect(frame.w).toBeGreaterThan(0);
        expect(frame.h).toBeGreaterThan(0);
      }
    }
  });

  it("offers one-photo spread layouts with bleed, margin, caption and overlay variants", () => {
    const onePhoto = layoutsFor({ kind: "spread", photoCount: 1 });
    expect(onePhoto).toHaveLength(6);
    expect(onePhoto.map((layout) => layout.id)).toEqual(
      expect.arrayContaining([
        "spread-1-1",
        "spread-1-2",
        "spread-1-3",
        "spread-1-4",
        "spread-1-5",
        "spread-1-6",
      ]),
    );
    expect(layoutById("spread-1-1")?.frames[0]).toEqual({ x: 0, y: 0, w: 1, h: 1 });
    expect(layoutById("spread-1-2")?.frames[0]).toEqual({ x: 0.035, y: 0.06, w: 0.93, h: 0.88 });
    for (const id of ["spread-1-1", "spread-1-4"]) {
      const frame = layoutById(id)?.frames[0];
      expect(frame?.x).toBeLessThan(0.5);
      expect((frame?.x ?? 0) + (frame?.w ?? 0)).toBeGreaterThan(0.5);
    }
    expect(layoutById("spread-1-3")?.textSlots?.length).toBe(1);
    expect(layoutById("spread-1-4")?.textSlots?.[0]?.style?.color).toBe("#fffaf4");
    expect(layoutById("spread-1-5")?.frames[0]?.w).toBeGreaterThan(
      layoutById("spread-1-5")?.textSlots?.[0]?.w ?? 0,
    );
    expect(layoutById("spread-1-6")?.frames[0]?.x).toBeGreaterThan(0.3);
  });

  it("keeps layout text slots inside the spread", () => {
    for (const layout of layouts) {
      for (const slot of layout.textSlots ?? []) {
        expect(slot.x).toBeGreaterThanOrEqual(0);
        expect(slot.y).toBeGreaterThanOrEqual(0);
        expect(slot.x + slot.w).toBeLessThanOrEqual(1.0001);
        expect(slot.y + slot.h).toBeLessThanOrEqual(1.0001);
      }
    }
  });

  it("filters by photo count, orientation and cover target", () => {
    expect(layoutsFor({ kind: "one-page", photoCount: 3 })).toHaveLength(4);
    expect(layoutsFor({ kind: "spread", orientation: "landscape" }).length).toBeGreaterThan(0);
    expect(layoutsFor({ kind: "cover", target: "front" })).toHaveLength(6);
    expect(layoutPhotoCounts("spread")).toContain(11);
    expect(layoutById("one-1-1")?.kind).toBe("one-page");
  });
});

describe("original assets", () => {
  it("generates recolourable pattern previews", () => {
    expect(backgroundPatterns.length).toBeGreaterThanOrEqual(6);
    const url = patternDataUrl("dots", "#1d4ed8");
    expect(url.startsWith("data:image/svg+xml")).toBe(true);
    expect(decodeURIComponent(url)).toContain("#1d4ed8");
  });

  it("generates recolourable sticker previews", () => {
    expect(stickers.length).toBeGreaterThanOrEqual(8);
    expect(stickerById("heart")?.label).toBe("Heart");
    const url = stickerDataUrl("heart", "#0f766e");
    expect(decodeURIComponent(url)).toContain("#0f766e");
  });
});

describe("layout adaptation helpers", () => {
  it("aspectFit contains, covers and stretches with alignment", async () => {
    const { aspectFit } = await import("./adapt");
    const contain = aspectFit({
      source: { width: 200, height: 100 },
      target: { width: 100, height: 100 },
    });
    expect(contain).toMatchObject({
      x: 0,
      y: 25,
      width: 100,
      height: 50,
      scaleX: 0.5,
      scaleY: 0.5,
      mode: "contain",
      overflowX: false,
      overflowY: false,
    });
    const cover = aspectFit({
      source: { width: 200, height: 100 },
      target: { width: 100, height: 100 },
      mode: "cover",
      align: "start",
    });
    expect(cover).toMatchObject({
      x: 0,
      y: 0,
      width: 200,
      height: 100,
      overflowX: true,
      overflowY: false,
    });
    const stretch = aspectFit({
      source: { width: 200, height: 100 },
      target: { width: 100, height: 100 },
      mode: "stretch",
    });
    expect(stretch).toMatchObject({ scaleX: 0.5, scaleY: 1, width: 100, height: 100 });
  });

  it("adaptLayout maps frames into millimetres and respects margins", async () => {
    const { adaptLayout } = await import("./adapt");
    const layout = layoutById("spread-1-2")!;
    const contained = adaptLayout(layout, {
      widthMm: 400,
      heightMm: 200,
      marginMm: 10,
      sourceAspectRatio: 1,
    });
    expect(contained.content).toMatchObject({ width: 180, height: 180, x: 100, y: 0 });
    const frame = contained.frames[0]!;
    expect(frame.xMm).toBeGreaterThanOrEqual(10);
    expect(frame.yMm).toBeGreaterThanOrEqual(10);
    expect(frame.xMm + frame.wMm).toBeLessThanOrEqual(390.0001);
    expect(frame.yMm + frame.hMm).toBeLessThanOrEqual(190.0001);

    const stretched = adaptLayout(layout, {
      widthMm: 400,
      heightMm: 200,
      mode: "stretch",
    });
    expect(stretched.frames[0]?.xMm).toBeCloseTo(14);
    expect(stretched.frames[0]?.yMm).toBeCloseTo(12);
    expect(stretched.frames[0]?.wMm).toBeCloseTo(372);
    expect(stretched.frames[0]?.hMm).toBeCloseTo(176);
  });
});
