"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { renderAdjustedPreview, type PreviewQuality } from "./adjustment-renderer";
import { useImage } from "./use-image";
import type { PhotoAdjustments } from "@photobook/document";

/**
 * Loads an image with CORS enabled when possible and renders the adjustment
 * preview. While a slider is dragging pass `quality: "low"`; on release switch
 * back to `"full"` so the cached high-resolution canvas is used.
 */
export function useAdjustedImage(
  url: string | null | undefined,
  adjustments: PhotoAdjustments | null | undefined,
  options: { maxEdge: number; quality: PreviewQuality; enabled?: boolean },
): {
  image: HTMLImageElement | null;
  canvas: HTMLCanvasElement | null;
  error: boolean;
  rendering: boolean;
} {
  const cors = useImage(url, { crossOrigin: true });
  const plain = useImage(url);
  const image = cors.image ?? plain.image;
  const [state, setState] = useState<{
    key: string;
    canvas: HTMLCanvasElement | null;
  }>({ key: "", canvas: null });
  const frame = useRef<number | null>(null);
  const enabled = options.enabled !== false && Boolean(adjustments);
  const maxEdge = Math.max(96, Math.round(options.maxEdge));
  const key = useMemo(
    () =>
      adjustments
        ? `${url ?? ""}|${JSON.stringify(adjustments)}|${maxEdge}|${options.quality}`
        : "",
    [url, adjustments, maxEdge, options.quality],
  );

  useEffect(() => {
    if (!image || !adjustments || !enabled) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setState({ key: "", canvas: null });
      return;
    }
    let cancelled = false;
    if (frame.current) cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      if (cancelled) return;
      try {
        const canvas = renderAdjustedPreview(image, adjustments, {
          maxEdge,
          quality: options.quality,
        });
        setState({ key, canvas });
      } catch {
        setState({ key, canvas: null });
      }
    });
    return () => {
      cancelled = true;
      if (frame.current) cancelAnimationFrame(frame.current);
    };
  }, [image, adjustments, enabled, key, maxEdge, options.quality]);

  return {
    image,
    canvas: state.key === key ? state.canvas : null,
    error: plain.error,
    rendering: Boolean(image && adjustments && enabled && state.key !== key),
  };
}
