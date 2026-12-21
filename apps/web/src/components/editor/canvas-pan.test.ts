import { describe, expect, it } from "vitest";

import { clampPan, panBounds, zoomPanAnchor } from "./canvas-pan";

const viewport = { width: 1000, height: 800 };
const viewSize = { width: 500, height: 400 };

describe("panBounds and clampPan", () => {
  it("keeps a 48px page edge inside the viewport", () => {
    const bounds = panBounds({ viewport, viewSize, zoom: 1, fitScale: 1 });
    expect(bounds).toEqual({ minX: -702, maxX: 702, minY: -552, maxY: 552 });
    expect(clampPan({ x: 10_000, y: -10_000 }, bounds)).toEqual({ x: 702, y: -552 });
  });

  it("expands bounds as the zoom increases", () => {
    const bounds = panBounds({ viewport, viewSize, zoom: 2, fitScale: 1 });
    expect(bounds.minX).toBe(-952);
    expect(bounds.maxX).toBe(952);
  });
});

describe("zoomPanAnchor", () => {
  it("keeps the centre point stable", () => {
    const result = zoomPanAnchor({
      point: { x: 500, y: 400 },
      pan: { x: 0, y: 0 },
      zoom: 1,
      nextZoom: 2,
      fitScale: 1,
      viewport,
      viewSize,
    });
    expect(result.zoom).toBe(2);
    expect(result.pan).toEqual({ x: 0, y: 0 });
  });

  it("keeps an off-centre point under the cursor", () => {
    const point = { x: 750, y: 400 };
    const result = zoomPanAnchor({
      point,
      pan: { x: 0, y: 0 },
      zoom: 1,
      nextZoom: 2,
      fitScale: 1,
      viewport,
      viewSize,
    });
    const scale = 2;
    const offsetX = (viewport.width - viewSize.width * scale) / 2;
    const screenX = offsetX + result.pan.x + ((point.x - 0 - 250) / 1) * scale;
    expect(screenX).toBeCloseTo(point.x);
  });
});
