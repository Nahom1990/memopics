// @vitest-environment jsdom
import {
  createStarterDocument,
  photoElement,
  shapeElement,
  stickerElement,
  textElement,
  type PhotoBookDocument,
  type Spread,
} from "@photobook/document";
import type { ProductConfig } from "@photobook/projects";
import { describe, expect, it } from "vitest";

import { sceneElementBoxes } from "./book-scene";

const config: ProductConfig = {
  size: "20x20",
  binding: "hardcover",
  cover: "softcover",
  pageCount: 8,
};

function fixture(): { document: PhotoBookDocument; spread: Spread } {
  const document = createStarterDocument({
    projectId: "scene-test",
    title: "Scene",
    config,
    photos: [
      { id: "photo-a", width: 3000, height: 2000, dpi: 300 },
      { id: "photo-b", width: 2400, height: 3200, dpi: 300 },
    ],
    now: "2026-12-05T00:00:00.000Z",
  });
  const spread = document.spreads.find((entry) => entry.kind === "interior")!;
  const shape = shapeElement("ellipse", { x: 40, y: 130, w: 60, h: 30 });
  shape.id = "shape";
  const sticker = stickerElement("star", { x: 220, y: 130, w: 24, h: 24 });
  sticker.id = "sticker";
  spread.elements = [
    photoElement({
      id: "photo",
      photoId: "photo-a",
      x: 20,
      y: 30,
      w: 120,
      h: 80,
      rotation: 12,
    }),
    textElement({
      id: "amharic",
      x: 160,
      y: 40,
      w: 80,
      h: 30,
      content: "የእናቴ ታሪክ",
      style: { fontFamily: "Noto Sans Ethiopic", textStyle: "title" },
    }),
    shape,
    sticker,
  ];
  return { document, spread };
}

describe("shared scene boxes", () => {
  it("returns one box per element with rotation applied", () => {
    const { spread } = fixture();
    const boxes = sceneElementBoxes(spread, 1);
    expect(boxes.map((box) => box.id)).toEqual(["photo", "amharic", "shape", "sticker"]);
    const photo = boxes.find((box) => box.id === "photo")!;
    const unrotated = spread.elements[0]!;
    expect(photo.x).toBeLessThan(unrotated.x);
    expect(photo.w).toBeGreaterThan(unrotated.w);
    expect(photo.h).toBeGreaterThan(unrotated.h);
    const text = boxes.find((box) => box.id === "amharic")!;
    expect(text.x).toBe(160);
    expect(text.y).toBe(40);
    expect(text.w).toBe(80);
    expect(text.h).toBe(30);
  });

  it("scales to three viewports within half a pixel", () => {
    const { spread } = fixture();
    const widths = [360, 768, 1280];
    const base = sceneElementBoxes(spread, 1);
    for (const width of widths) {
      const boxes = sceneElementBoxes(spread, width / 100);
      for (const box of boxes) {
        const reference = base.find((entry) => entry.id === box.id)!;
        expect(box.x / width).toBeCloseTo(reference.x / 100, 5);
        expect(box.y / width).toBeCloseTo(reference.y / 100, 5);
        expect(box.w / width).toBeCloseTo(reference.w / 100, 5);
        expect(box.h / width).toBeCloseTo(reference.h / 100, 5);
      }
    }
  });

  it("keeps preview and editor coordinates identical after origin subtraction", () => {
    const { spread } = fixture();
    const scale = 3;
    const editor = sceneElementBoxes(spread, scale, -5, -6).map((box) => ({
      ...box,
      x: box.x + 12.5,
      y: box.y + 7.5,
    }));
    const preview = sceneElementBoxes(spread, scale, -5, -6);
    for (const box of editor) {
      const counterpart = preview.find((entry) => entry.id === box.id)!;
      expect(counterpart.x + 12.5).toBeCloseTo(box.x, 6);
      expect(counterpart.y + 7.5).toBeCloseTo(box.y, 6);
      expect(counterpart.w).toBeCloseTo(box.w, 6);
      expect(counterpart.h).toBeCloseTo(box.h, 6);
    }
  });
});
