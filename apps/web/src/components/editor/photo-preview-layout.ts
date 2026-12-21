export interface PreviewRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface PreviewSize {
  width: number;
  height: number;
}

export interface PreviewPlacement {
  visible: boolean;
  side: "left" | "right";
  x: number;
  y: number;
  width: number;
  height: number;
  arrowY: number;
}

export const PREVIEW_CARD_WIDTH = 320;
export const PREVIEW_CARD_HEIGHT = 360;
export const PREVIEW_CARD_MIN_WIDTH = 220;
export const PREVIEW_CARD_GAP = 12;
export const PREVIEW_VIEWPORT_MARGIN = 12;

export function sanitizePhotoName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? name;
  const cleaned = Array.from(base)
    .filter((character) => {
      const code = character.charCodeAt(0);
      return code > 31 && code !== 127;
    })
    .join("");
  return cleaned.replace(/\s+/g, " ").trim().slice(0, 160);
}

/**
 * Places the preview on the side of the panel with room, aligned to the
 * hovered thumbnail and clamped inside the viewport. The panel is never
 * covered: when neither side has the minimum card width the card is hidden.
 */
export function computePhotoPreviewPlacement(input: {
  anchor: PreviewRect;
  panel: PreviewRect;
  viewport: PreviewSize;
  cardWidth?: number;
  cardHeight?: number;
  gap?: number;
  margin?: number;
}): PreviewPlacement {
  const gap = input.gap ?? PREVIEW_CARD_GAP;
  const margin = input.margin ?? PREVIEW_VIEWPORT_MARGIN;
  const maxWidth = Math.max(0, input.viewport.width - margin * 2);
  const maxHeight = Math.max(0, input.viewport.height - margin * 2);
  const requestedWidth = Math.min(input.cardWidth ?? PREVIEW_CARD_WIDTH, maxWidth);
  const requestedHeight = Math.min(input.cardHeight ?? PREVIEW_CARD_HEIGHT, maxHeight);
  const rightRoom = input.viewport.width - input.panel.right - gap - margin;
  const leftRoom = input.panel.left - gap - margin;
  const side: "left" | "right" =
    rightRoom >= requestedWidth || rightRoom >= leftRoom ? "right" : "left";
  const available = side === "right" ? rightRoom : leftRoom;
  const width = Math.min(requestedWidth, available);
  if (width < PREVIEW_CARD_MIN_WIDTH || requestedHeight <= 0) {
    return {
      visible: false,
      side,
      x: 0,
      y: 0,
      width: Math.max(0, width),
      height: requestedHeight,
      arrowY: 0,
    };
  }

  const rawX = side === "right" ? input.panel.right + gap : input.panel.left - gap - width;
  const x = Math.max(margin, Math.min(input.viewport.width - width - margin, rawX));
  const centeredY = input.anchor.top + input.anchor.height / 2 - requestedHeight / 2;
  const y = Math.max(margin, Math.min(input.viewport.height - requestedHeight - margin, centeredY));
  const anchorCenterY = input.anchor.top + input.anchor.height / 2;
  const arrowY = Math.max(20, Math.min(requestedHeight - 20, anchorCenterY - y));

  return {
    visible: true,
    side,
    x,
    y,
    width,
    height: requestedHeight,
    arrowY,
  };
}
