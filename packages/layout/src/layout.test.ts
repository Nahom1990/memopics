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
    expect(layouts.filter((layout) => layout.kind === "spread")).toHaveLength(42);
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

  it("offers one-photo spread layouts with bleed and margin variants", () => {
    const onePhoto = layoutsFor({ kind: "spread", photoCount: 1 });
    expect(onePhoto.map((layout) => layout.id)).toEqual(
      expect.arrayContaining(["spread-1-1", "spread-1-2"]),
    );
    expect(layoutById("spread-1-1")?.frames[0]).toEqual({ x: 0, y: 0, w: 1, h: 1 });
    expect(layoutById("spread-1-2")?.frames[0]).toEqual({ x: 0.035, y: 0.06, w: 0.93, h: 0.88 });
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
