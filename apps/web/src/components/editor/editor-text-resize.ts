export type TextGrip =
  "left" | "right" | "top" | "bottom" | "top-left" | "top-right" | "bottom-left" | "bottom-right";

export interface TextBoxRect {
  x: number;
  y: number;
  w: number;
  h: number;
  fontSizePt: number;
}

export function isCornerGrip(grip: TextGrip): boolean {
  return grip.includes("-");
}

/**
 * Resize a text box in millimetres. Edge grips change one dimension only;
 * corner grips scale the box and font together, with the opposite corner held.
 */
export function resizeTextBox(
  start: TextBoxRect,
  grip: TextGrip,
  dxMm: number,
  dyMm: number,
): TextBoxRect {
  const left = grip.includes("left");
  const right = grip.includes("right");
  const top = grip.includes("top");
  const bottom = grip.includes("bottom");
  const min = 4;
  let x = start.x;
  let y = start.y;
  let w = start.w;
  let h = start.h;

  if (left) {
    x = start.x + dxMm;
    w = start.w - dxMm;
  }
  if (right) w = start.w + dxMm;
  if (top) {
    y = start.y + dyMm;
    h = start.h - dyMm;
  }
  if (bottom) h = start.h + dyMm;

  if (w < min) {
    if (left) x = start.x + start.w - min;
    w = min;
  }
  if (h < min) {
    if (top) y = start.y + start.h - min;
    h = min;
  }

  if (!isCornerGrip(grip)) {
    return { x, y, w, h, fontSizePt: start.fontSizePt };
  }

  const scale = Math.max(0.05, (w / start.w + h / start.h) / 2);
  const nextW = Math.max(min, start.w * scale);
  const nextH = Math.max(min, start.h * scale);
  const nextX = left ? start.x + start.w - nextW : start.x;
  const nextY = top ? start.y + start.h - nextH : start.y;
  return {
    x: nextX,
    y: nextY,
    w: nextW,
    h: nextH,
    fontSizePt: Math.max(4, Math.min(240, start.fontSizePt * scale)),
  };
}

export function gripCursor(grip: TextGrip): string {
  if (grip === "left" || grip === "right") return "ew-resize";
  if (grip === "top" || grip === "bottom") return "ns-resize";
  if (grip === "top-left" || grip === "bottom-right") return "nwse-resize";
  return "nesw-resize";
}
