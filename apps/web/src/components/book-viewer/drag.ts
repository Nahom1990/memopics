import {
  clampPan,
  panBounds,
  zoomPanAnchor,
  type CanvasPan,
  type CanvasPoint,
  type CanvasSize,
} from "../editor/canvas-pan";

import { BOOK_VIEWER_CONFIG } from "./config";

export type DragOutcome = "next" | "previous" | "snap-back";

export interface DragDecisionInput {
  deltaX: number;
  elapsedMs: number;
  spanPx: number;
  distanceRatio?: number;
  velocityPxPerMs?: number;
  velocityMinDistancePx?: number;
}

/**
 * Release decision for a pointer drag/swipe. A release turns the page when it
 * crosses 35% of the page width or flicks with sufficient velocity; otherwise
 * it snaps back. Dragging left advances, dragging right goes back.
 */
export function dragDecision(input: DragDecisionInput): DragOutcome {
  const distanceRatio = input.distanceRatio ?? BOOK_VIEWER_CONFIG.drag.distanceRatio;
  const velocityThreshold = input.velocityPxPerMs ?? BOOK_VIEWER_CONFIG.drag.velocityPxPerMs;
  const minVelocityDistance =
    input.velocityMinDistancePx ?? BOOK_VIEWER_CONFIG.drag.velocityMinDistancePx;
  const deltaX = Number.isFinite(input.deltaX) ? input.deltaX : 0;
  const distance = Math.abs(deltaX);
  if (distance === 0 || input.spanPx <= 0) return "snap-back";
  const elapsed = Math.max(1, Number.isFinite(input.elapsedMs) ? input.elapsedMs : 1);
  const velocity = distance / elapsed;
  const passesDistance = distance >= input.spanPx * distanceRatio;
  const passesVelocity = velocity >= velocityThreshold && distance >= minVelocityDistance;
  if (!passesDistance && !passesVelocity) return "snap-back";
  return deltaX < 0 ? "next" : "previous";
}

/** Clamped visual drag offset (fraction of page width) while dragging. */
export function dragOffsetPx(deltaX: number, spanPx: number): number {
  const max = Math.max(0, spanPx) * BOOK_VIEWER_CONFIG.drag.maxDragOffsetRatio;
  return Math.max(-max, Math.min(max, deltaX));
}

/** True when a touch/pointer release should advance or reverse the page. */
export function isHorizontalSwipe(
  deltaX: number,
  deltaY: number,
  minPx: number = BOOK_VIEWER_CONFIG.drag.swipeMinPx,
): boolean {
  return Math.abs(deltaX) >= minPx && Math.abs(deltaX) > Math.abs(deltaY) * 1.25;
}

export interface ZoomState {
  zoom: number;
  pan: CanvasPan;
}

export function clampViewerZoom(zoom: number): number {
  const { min, max } = BOOK_VIEWER_CONFIG.zoom;
  return Math.max(min, Math.min(max, zoom));
}

export function fitViewSize(input: {
  pageWidthPx: number;
  pageHeightPx: number;
  spreadWidthPx: number;
}): CanvasSize {
  return { width: input.spreadWidthPx, height: input.pageHeightPx };
}

/**
 * Zoom anchored at a viewport point using the same maths as the editor pan
 * tool (`canvas-pan.ts`), with fitScale fixed at 1 because the viewer book is
 * already fitted to the stage.
 */
export function zoomViewerAt(input: {
  viewport: CanvasSize;
  viewSize: CanvasSize;
  point: CanvasPoint;
  zoom: number;
  pan: CanvasPan;
  nextZoom: number;
}): ZoomState {
  const nextZoom = clampViewerZoom(input.nextZoom);
  const result = zoomPanAnchor({
    point: input.point,
    pan: input.pan,
    zoom: input.zoom,
    nextZoom,
    fitScale: 1,
    viewport: input.viewport,
    viewSize: input.viewSize,
    margin: BOOK_VIEWER_CONFIG.zoom.panMarginPx,
  });
  return { zoom: result.zoom, pan: result.pan };
}

export function panViewerBy(input: {
  viewport: CanvasSize;
  viewSize: CanvasSize;
  zoom: number;
  pan: CanvasPan;
  deltaX: number;
  deltaY: number;
}): CanvasPan {
  const next = { x: input.pan.x + input.deltaX, y: input.pan.y + input.deltaY };
  if (input.zoom <= BOOK_VIEWER_CONFIG.zoom.min) return { x: 0, y: 0 };
  const bounds = panBounds({
    viewport: input.viewport,
    viewSize: input.viewSize,
    zoom: input.zoom,
    fitScale: 1,
    margin: BOOK_VIEWER_CONFIG.zoom.panMarginPx,
  });
  return clampPan(next, bounds);
}

export function resetZoomState(): ZoomState {
  return { zoom: BOOK_VIEWER_CONFIG.zoom.min, pan: { x: 0, y: 0 } };
}

export function pinchMetrics(
  first: CanvasPoint,
  second: CanvasPoint,
): { distance: number; center: CanvasPoint } {
  const dx = second.x - first.x;
  const dy = second.y - first.y;
  return {
    distance: Math.hypot(dx, dy),
    center: { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 },
  };
}
