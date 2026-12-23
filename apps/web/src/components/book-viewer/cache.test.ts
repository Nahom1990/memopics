import { describe, expect, it, vi } from "vitest";

import { BoundedImageCache, type LoadableImage } from "./cache";

import type { BoundedImageCacheOptions } from "./cache";

class FakeImage implements LoadableImage {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  src = "";
  decoding?: string;
  crossOrigin?: string | null;
}

function makeCache(limit: number, onEvict?: (url: string) => void) {
  const images: FakeImage[] = [];
  const options: BoundedImageCacheOptions = {
    limit,
    createImage: () => {
      const image = new FakeImage();
      images.push(image);
      return image;
    },
  };
  if (onEvict) options.onEvict = onEvict;
  const cache = new BoundedImageCache(options);
  return { cache, images };
}

describe("BoundedImageCache", () => {
  it("loads, emits and tracks status transitions", () => {
    const { cache, images } = makeCache(3);
    const listener = vi.fn();
    const unsubscribe = cache.subscribe(listener);

    cache.preload(["a", "b"]);
    expect(cache.size).toBe(2);
    expect(cache.status("a")).toBe("loading");
    expect(images[0]?.src).toBe("a");
    expect(images[0]?.decoding).toBe("async");

    images[0]?.onload?.();
    expect(cache.status("a")).toBe("loaded");
    images[1]?.onerror?.();
    expect(cache.status("b")).toBe("error");
    expect(listener).toHaveBeenCalled();

    unsubscribe();
    cache.evict("a");
    expect(cache.status("a")).toBe("idle");
  });

  it("evicts least-recently-used entries above the bound and notifies the shared cache hook", () => {
    const evicted: string[] = [];
    const { cache } = makeCache(3, (url) => evicted.push(url));

    cache.preload(["a", "b", "c"]);
    // Touch a so b becomes the least recently used entry.
    expect(cache.peek("a")?.url).toBe("a");
    cache.preload(["d"]);

    expect(cache.size).toBe(3);
    expect(cache.status("b")).toBe("idle");
    expect(cache.status("a")).toBe("loading");
    expect(cache.status("c")).toBe("loading");
    expect(cache.status("d")).toBe("loading");
    expect(evicted).toEqual(["b"]);
  });

  it("pins keepUrls while evicting other cached URLs", () => {
    const evicted: string[] = [];
    const { cache } = makeCache(2, (url) => evicted.push(url));

    cache.preload(["current", "neighbor", "old"], ["current"]);
    expect(cache.status("current")).toBe("loading");
    expect(cache.size).toBe(2);
    expect(evicted).toHaveLength(1);
    expect(evicted).not.toContain("current");
  });

  it("retries a failed URL and clears all entries on unmount", () => {
    const evicted: string[] = [];
    const { cache, images } = makeCache(4, (url) => evicted.push(url));
    cache.preload(["broken"]);
    images[0]?.onerror?.();
    expect(cache.status("broken")).toBe("error");

    cache.retry("broken");
    expect(cache.status("broken")).toBe("loading");
    expect(images).toHaveLength(2);

    cache.clear();
    expect(cache.size).toBe(0);
    expect(evicted).toContain("broken");
    cache.clear();
    expect(cache.size).toBe(0);
  });
});
