export interface CanvasSize {
  width: number;
  height: number;
}

export interface CanvasPoint {
  x: number;
  y: number;
}

export interface CanvasPan {
  x: number;
  y: number;
}

export interface PanBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export const PAN_EDGE_MARGIN_PX = 48;

/**
 * The canvas is centred before `pan` is applied. These bounds keep at least
 * `margin` pixels of the page inside the viewport so the book cannot be lost.
 */
export function panBounds(input: {
  viewport: CanvasSize;
  viewSize: CanvasSize;
  zoom: number;
  fitScale: number;
  margin?: number;
}): PanBounds {
  const margin = input.margin ?? PAN_EDGE_MARGIN_PX;
  const scale = Math.max(0.0001, input.fitScale * input.zoom);
  const contentWidth = input.viewSize.width * scale;
  const contentHeight = input.viewSize.height * scale;
  const offsetX = (input.viewport.width - contentWidth) / 2;
  const offsetY = (input.viewport.height - contentHeight) / 2;
  return {
    minX: margin - offsetX - contentWidth,
    maxX: input.viewport.width - margin - offsetX,
    minY: margin - offsetY - contentHeight,
    maxY: input.viewport.height - margin - offsetY,
  };
}

export function clampPan(pan: CanvasPan, bounds: PanBounds): CanvasPan {
  return {
    x: Math.max(bounds.minX, Math.min(bounds.maxX, pan.x)),
    y: Math.max(bounds.minY, Math.min(bounds.maxY, pan.y)),
  };
}

/**
 * Changes zoom while keeping the content point under `point` fixed.
 * `fitScale` is the scale at zoom 1; the rendered scale is fitScale * zoom.
 */
export function zoomPanAnchor(input: {
  point: CanvasPoint;
  pan: CanvasPan;
  zoom: number;
  nextZoom: number;
  fitScale: number;
  viewport: CanvasSize;
  viewSize: CanvasSize;
  margin?: number;
}): { zoom: number; pan: CanvasPan } {
  const scale = Math.max(0.0001, input.fitScale * input.zoom);
  const nextScale = Math.max(0.0001, input.fitScale * input.nextZoom);
  const offsetX = (input.viewport.width - input.viewSize.width * scale) / 2;
  const offsetY = (input.viewport.height - input.viewSize.height * scale) / 2;
  const contentX = (input.point.x - input.pan.x - offsetX) / scale;
  const contentY = (input.point.y - input.pan.y - offsetY) / scale;
  const nextOffsetX = (input.viewport.width - input.viewSize.width * nextScale) / 2;
  const nextOffsetY = (input.viewport.height - input.viewSize.height * nextScale) / 2;
  const nextPan = {
    x: input.point.x - nextOffsetX - contentX * nextScale,
    y: input.point.y - nextOffsetY - contentY * nextScale,
  };
  const bounds = panBounds({
    viewport: input.viewport,
    viewSize: input.viewSize,
    zoom: input.nextZoom,
    fitScale: input.fitScale,
    ...(input.margin === undefined ? {} : { margin: input.margin }),
  });
  return {
    zoom: input.nextZoom,
    pan: clampPan(nextPan, bounds),
  };
}
