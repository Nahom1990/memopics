export interface SnapRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SnapTargetLine {
  positionMm: number;
  kind: "page" | "safe" | "center" | "element";
}

export interface SnapResult {
  x: number;
  y: number;
  deltaX: number;
  deltaY: number;
  guides: Array<{ orientation: "vertical" | "horizontal"; positionMm: number; kind: string }>;
}

function nearestDelta(
  edges: number[],
  lines: SnapTargetLine[],
  threshold: number,
): {
  delta: number;
  line: SnapTargetLine | null;
  edge: number;
} {
  let best: { delta: number; line: SnapTargetLine | null; edge: number } = {
    delta: 0,
    line: null,
    edge: 0,
  };
  let bestDistance = threshold + 1;
  for (const edge of edges) {
    for (const line of lines) {
      const distance = Math.abs(line.positionMm - edge);
      if (distance <= threshold && distance < bestDistance) {
        bestDistance = distance;
        best = { delta: line.positionMm - edge, line, edge };
      }
    }
  }
  return best;
}

export function snapRect(
  rect: SnapRect,
  options: {
    thresholdMm?: number;
    verticalLines?: SnapTargetLine[];
    horizontalLines?: SnapTargetLine[];
  } = {},
): SnapResult {
  const threshold = options.thresholdMm ?? 2.5;
  const verticalLines = options.verticalLines ?? [];
  const horizontalLines = options.horizontalLines ?? [];
  const xEdges = [rect.x, rect.x + rect.w / 2, rect.x + rect.w];
  const yEdges = [rect.y, rect.y + rect.h / 2, rect.y + rect.h];
  const xSnap = nearestDelta(xEdges, verticalLines, threshold);
  const ySnap = nearestDelta(yEdges, horizontalLines, threshold);

  const deltaX = xSnap.line ? xSnap.delta : 0;
  const deltaY = ySnap.line ? ySnap.delta : 0;
  const guides: SnapResult["guides"] = [];

  if (xSnap.line) {
    guides.push({
      orientation: "vertical",
      positionMm: xSnap.line.positionMm,
      kind: xSnap.line.kind,
    });
  }
  if (ySnap.line) {
    guides.push({
      orientation: "horizontal",
      positionMm: ySnap.line.positionMm,
      kind: ySnap.line.kind,
    });
  }

  return {
    x: rect.x + deltaX,
    y: rect.y + deltaY,
    deltaX,
    deltaY,
    guides,
  };
}

export function elementSnapLines(elements: Array<{ x: number; y: number; w: number; h: number }>): {
  vertical: SnapTargetLine[];
  horizontal: SnapTargetLine[];
} {
  const vertical: SnapTargetLine[] = [];
  const horizontal: SnapTargetLine[] = [];
  for (const element of elements) {
    for (const positionMm of [element.x, element.x + element.w / 2, element.x + element.w]) {
      vertical.push({ positionMm, kind: "element" });
    }
    for (const positionMm of [element.y, element.y + element.h / 2, element.y + element.h]) {
      horizontal.push({ positionMm, kind: "element" });
    }
  }
  return { vertical, horizontal };
}

export function pageSnapLines(
  pageWidths: Array<{ x: number; width: number }>,
  pageHeight: number,
  safeMm: number,
): { vertical: SnapTargetLine[]; horizontal: SnapTargetLine[] } {
  const vertical: SnapTargetLine[] = [];
  const horizontal: SnapTargetLine[] = [
    { positionMm: 0, kind: "page" },
    { positionMm: pageHeight / 2, kind: "center" },
    { positionMm: pageHeight, kind: "page" },
    { positionMm: safeMm, kind: "safe" },
    { positionMm: pageHeight - safeMm, kind: "safe" },
  ];
  for (const page of pageWidths) {
    vertical.push(
      { positionMm: page.x, kind: "page" },
      { positionMm: page.x + page.width / 2, kind: "center" },
      { positionMm: page.x + page.width, kind: "page" },
      { positionMm: page.x + safeMm, kind: "safe" },
      { positionMm: page.x + page.width - safeMm, kind: "safe" },
    );
  }
  return { vertical, horizontal };
}
