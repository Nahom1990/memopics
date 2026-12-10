import { describe, expect, it } from "vitest";

import { resizeTextBox } from "./editor-text-resize";

const start = { x: 20, y: 30, w: 80, h: 40, fontSizePt: 16 };

describe("text box grip resizing", () => {
  it("changes only box width from a side grip", () => {
    expect(resizeTextBox(start, "right", 20, 0)).toEqual({
      x: 20,
      y: 30,
      w: 100,
      h: 40,
      fontSizePt: 16,
    });
    expect(resizeTextBox(start, "left", -20, 0)).toEqual({
      x: 0,
      y: 30,
      w: 100,
      h: 40,
      fontSizePt: 16,
    });
  });

  it("changes only box height from top and bottom grips", () => {
    expect(resizeTextBox(start, "bottom", 0, 20)).toEqual({
      x: 20,
      y: 30,
      w: 80,
      h: 60,
      fontSizePt: 16,
    });
    expect(resizeTextBox(start, "top", 0, -20)).toEqual({
      x: 20,
      y: 10,
      w: 80,
      h: 60,
      fontSizePt: 16,
    });
  });

  it("normalises every edge and corner grip", () => {
    const cases = [
      ["left", -20, 0, { x: 0, y: 30, w: 100, h: 40 }],
      ["right", 20, 0, { x: 20, y: 30, w: 100, h: 40 }],
      ["top", 0, -20, { x: 20, y: 10, w: 80, h: 60 }],
      ["bottom", 0, 20, { x: 20, y: 30, w: 80, h: 60 }],
      ["top-left", -20, -10, { x: 0, y: 20, w: 100, h: 50 }],
      ["top-right", 20, -10, { x: 20, y: 20, w: 100, h: 50 }],
      ["bottom-left", -20, 10, { x: 0, y: 30, w: 100, h: 50 }],
      ["bottom-right", 20, 10, { x: 20, y: 30, w: 100, h: 50 }],
    ] as const;
    for (const [grip, dx, dy, expected] of cases) {
      const next = resizeTextBox(start, grip, dx, dy);
      expect(next, grip).toMatchObject(expected);
    }
  });

  it("scales the box and font proportionally from a corner", () => {
    const next = resizeTextBox(start, "bottom-right", 40, 20);
    expect(next.w / start.w).toBeCloseTo(next.h / start.h);
    expect(next.fontSizePt / start.fontSizePt).toBeCloseTo(next.w / start.w);
    expect(next.x).toBe(start.x);
    expect(next.y).toBe(start.y);
  });

  it("holds the opposite corner when dragging a top-left corner", () => {
    const next = resizeTextBox(start, "top-left", -20, -10);
    expect(next.x + next.w).toBeCloseTo(start.x + start.w);
    expect(next.y + next.h).toBeCloseTo(start.y + start.h);
    expect(next.fontSizePt).toBeGreaterThan(start.fontSizePt);
  });

  it("never creates a box smaller than 4 mm", () => {
    const next = resizeTextBox(start, "top-left", 200, 200);
    expect(next.w).toBeGreaterThanOrEqual(4);
    expect(next.h).toBeGreaterThanOrEqual(4);
    expect(next.fontSizePt).toBeGreaterThanOrEqual(4);
  });
});
