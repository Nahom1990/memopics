import { describe, expect, it } from "vitest";

import {
  computePhotoPreviewPlacement,
  sanitizePhotoName,
  type PreviewRect,
} from "./photo-preview-layout";

function rect(left: number, top: number, width: number, height: number): PreviewRect {
  return { left, top, width, height, right: left + width, bottom: top + height };
}

const panel = rect(0, 0, 288, 900);

describe("computePhotoPreviewPlacement", () => {
  it("places the card to the right of the panel", () => {
    const placement = computePhotoPreviewPlacement({
      anchor: rect(20, 300, 120, 120),
      panel,
      viewport: { width: 1280, height: 900 },
    });
    expect(placement.visible).toBe(true);
    expect(placement.side).toBe("right");
    expect(placement.x).toBe(300);
    expect(placement.y).toBe(180);
    expect(placement.arrowY).toBe(180);
  });

  it("clamps to the top and bottom viewport edges", () => {
    const top = computePhotoPreviewPlacement({
      anchor: rect(20, 0, 120, 80),
      panel,
      viewport: { width: 1280, height: 900 },
    });
    expect(top.y).toBe(12);
    const bottom = computePhotoPreviewPlacement({
      anchor: rect(20, 820, 120, 80),
      panel,
      viewport: { width: 1280, height: 900 },
    });
    expect(bottom.y).toBe(528);
    expect(bottom.arrowY).toBe(332);
  });

  it("keeps the card fully visible at tablet widths", () => {
    const placement = computePhotoPreviewPlacement({
      anchor: rect(20, 300, 100, 100),
      panel: rect(0, 0, 224, 768),
      viewport: { width: 768, height: 768 },
    });
    expect(placement.visible).toBe(true);
    expect(placement.x).toBe(236);
    expect(placement.x + placement.width).toBeLessThanOrEqual(768 - 12);
  });

  it("flips to the left when the right side has no room", () => {
    const placement = computePhotoPreviewPlacement({
      anchor: rect(520, 200, 100, 100),
      panel: rect(500, 0, 280, 900),
      viewport: { width: 1000, height: 900 },
    });
    expect(placement.visible).toBe(true);
    expect(placement.side).toBe("left");
    expect(placement.x + placement.width).toBeLessThanOrEqual(500 - 12);
  });

  it("shrinks to the available side but hides when below the minimum", () => {
    const narrow = computePhotoPreviewPlacement({
      anchor: rect(20, 200, 100, 100),
      panel: rect(0, 0, 224, 500),
      viewport: { width: 480, height: 500 },
    });
    expect(narrow.visible).toBe(true);
    expect(narrow.width).toBe(232);
    expect(narrow.x).toBe(236);
    const tooNarrow = computePhotoPreviewPlacement({
      anchor: rect(20, 200, 100, 100),
      panel: rect(0, 0, 224, 500),
      viewport: { width: 420, height: 500 },
    });
    expect(tooNarrow.visible).toBe(false);
  });

  it("clamps the card height to the viewport", () => {
    const placement = computePhotoPreviewPlacement({
      anchor: rect(20, 100, 100, 100),
      panel: rect(0, 0, 288, 500),
      viewport: { width: 1280, height: 400 },
    });
    expect(placement.height).toBe(360);
    expect(placement.y).toBe(12);
  });
});

describe("sanitizePhotoName", () => {
  it("strips paths and control characters", () => {
    expect(sanitizePhotoName("C:\\photos\\family\u0000 trip.jpg")).toBe("family trip.jpg");
    expect(sanitizePhotoName("  a   b  ")).toBe("a b");
  });
});
