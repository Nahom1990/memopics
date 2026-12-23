"use client";

import { useEffect, useState } from "react";

const cache = new Map<string, HTMLImageElement>();
const corsCache = new Map<string, HTMLImageElement>();

/** Remove a URL from the shared plain/CORS caches (viewer LRU eviction). */
export function evictImage(url: string): void {
  cache.delete(url);
  corsCache.delete(url);
}

/** Current number of cached bitmaps, used by viewer memory-budget tests. */
export function imageCacheSizes(): { plain: number; cors: number; total: number } {
  return { plain: cache.size, cors: corsCache.size, total: cache.size + corsCache.size };
}

export function clearImageCache(): void {
  cache.clear();
  corsCache.clear();
}

export function useImage(
  url: string | null | undefined,
  options: { crossOrigin?: boolean } = {},
): {
  image: HTMLImageElement | null;
  error: boolean;
} {
  const store = options.crossOrigin ? corsCache : cache;
  const cached = url ? (store.get(url) ?? null) : null;
  const [state, setState] = useState<{
    url: string | null;
    image: HTMLImageElement | null;
    error: boolean;
  }>({ url: url ?? null, image: cached, error: false });

  useEffect(() => {
    if (!url || store.has(url)) return;
    let cancelled = false;
    const next = new window.Image();
    next.decoding = "async";
    if (options.crossOrigin) next.crossOrigin = "anonymous";
    next.onload = () => {
      store.set(url, next);
      if (!cancelled) setState({ url, image: next, error: false });
    };
    next.onerror = () => {
      if (!cancelled) setState({ url, image: null, error: true });
    };
    next.src = url;
    return () => {
      cancelled = true;
    };
  }, [url, options.crossOrigin, store]);

  if (state.url === (url ?? null)) return { image: state.image, error: state.error };
  return { image: cached, error: false };
}
