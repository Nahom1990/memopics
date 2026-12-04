import { describe, expect, it } from "vitest";

import { elementSnapLines, pageSnapLines, snapRect } from "./snapping";

describe("snapRect", () => {
  it("snaps the nearest edge to a guide inside the threshold", () => {
    const result = snapRect(
      { x: 20.8, y: 30, w: 40, h: 20 },
      {
        thresholdMm: 2.5,
        verticalLines: [{ positionMm: 20, kind: "page" }],
        horizontalLines: [{ positionMm: 70, kind: "center" }],
      },
    );

    expect(result.deltaX).toBeCloseTo(-0.8);
    expect(result.x).toBeCloseTo(20);
    expect(result.deltaY).toBe(0);
    expect(result.guides).toEqual([{ orientation: "vertical", positionMm: 20, kind: "page" }]);
  });

  it("snaps the centre and far edge when they are closer than the near edge", () => {
    const centre = snapRect(
      { x: 48.5, y: 0, w: 20, h: 10 },
      {
        thresholdMm: 2.5,
        verticalLines: [{ positionMm: 60, kind: "element" }],
      },
    );
    const far = snapRect(
      { x: 38, y: 0, w: 20, h: 10 },
      {
        thresholdMm: 2.5,
        verticalLines: [{ positionMm: 60, kind: "element" }],
      },
    );

    expect(centre.x).toBeCloseTo(50);
    expect(centre.deltaX).toBeCloseTo(1.5);
    expect(far.x).toBeCloseTo(40);
    expect(far.deltaX).toBeCloseTo(2);
    expect(far.guides[0]).toMatchObject({
      orientation: "vertical",
      positionMm: 60,
      kind: "element",
    });
  });

  it("leaves the rect unchanged when every guide is outside the threshold", () => {
    const result = snapRect(
      { x: 10, y: 10, w: 10, h: 10 },
      {
        thresholdMm: 1,
        verticalLines: [{ positionMm: 30, kind: "page" }],
        horizontalLines: [{ positionMm: 40, kind: "safe" }],
      },
    );

    expect(result).toMatchObject({ x: 10, y: 10, deltaX: 0, deltaY: 0, guides: [] });
  });

  it("uses a 2.5 mm threshold by default", () => {
    const inside = snapRect(
      { x: 2.4, y: 0, w: 10, h: 10 },
      { verticalLines: [{ positionMm: 0, kind: "page" }] },
    );
    const outside = snapRect(
      { x: 2.6, y: 0, w: 10, h: 10 },
      { verticalLines: [{ positionMm: 0, kind: "page" }] },
    );

    expect(inside.deltaX).toBeCloseTo(-2.4);
    expect(outside.deltaX).toBe(0);
  });
});

describe("snap lines", () => {
  it("adds left, centre and right lines for every element", () => {
    const result = elementSnapLines([{ x: 10, y: 20, w: 30, h: 40 }]);
    expect(result.vertical.map((line) => line.positionMm)).toEqual([10, 25, 40]);
    expect(result.horizontal.map((line) => line.positionMm)).toEqual([20, 40, 60]);
    expect(result.vertical.every((line) => line.kind === "element")).toBe(true);
  });

  it("adds page, centre and safe lines for each page", () => {
    const result = pageSnapLines(
      [
        { x: 0, width: 200 },
        { x: 200, width: 200 },
      ],
      200,
      5,
    );

    expect(result.vertical.map((line) => line.positionMm)).toEqual([
      0, 100, 200, 5, 195, 200, 300, 400, 205, 395,
    ]);
    expect(result.horizontal.map((line) => line.kind)).toEqual([
      "page",
      "center",
      "page",
      "safe",
      "safe",
    ]);
  });
});
