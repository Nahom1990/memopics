"use client";

import { useEffect, useState } from "react";

const cache = new Map<string, HTMLImageElement>();

export function useImage(url: string | null | undefined): {
  image: HTMLImageElement | null;
  error: boolean;
} {
  const cached = url ? (cache.get(url) ?? null) : null;
  const [state, setState] = useState<{
    url: string | null;
    image: HTMLImageElement | null;
    error: boolean;
  }>({ url: url ?? null, image: cached, error: false });

  useEffect(() => {
    if (!url || cache.has(url)) return;
    let cancelled = false;
    const next = new window.Image();
    next.decoding = "async";
    next.onload = () => {
      cache.set(url, next);
      if (!cancelled) setState({ url, image: next, error: false });
    };
    next.onerror = () => {
      if (!cancelled) setState({ url, image: null, error: true });
    };
    next.src = url;
    return () => {
      cancelled = true;
    };
  }, [url]);

  if (state.url === (url ?? null)) return { image: state.image, error: state.error };
  return { image: cached, error: false };
}
