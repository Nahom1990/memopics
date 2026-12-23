import { BOOK_VIEWER_CONFIG } from "./config";

export type ImageLoadStatus = "loading" | "loaded" | "error";

export interface LoadableImage {
  onload: (() => void) | null;
  onerror: (() => void) | null;
  src: string;
  decoding?: string;
  crossOrigin?: string | null;
}

export interface CachedImageEntry {
  url: string;
  status: ImageLoadStatus;
  image: LoadableImage | null;
  lastUsed: number;
  attempts: number;
}

export interface BoundedImageCacheOptions {
  limit?: number;
  createImage?: () => LoadableImage;
  onEvict?: (url: string) => void;
}

function browserImage(): LoadableImage {
  return new window.Image() as unknown as LoadableImage;
}

/**
 * Bounded LRU image cache used by the viewer's current ±2 preload window.
 * Evicted URLs are also removed from the shared Konva image cache through the
 * optional `onEvict` hook so memory stays bounded on long books.
 */
export class BoundedImageCache {
  readonly limit: number;
  private readonly entries = new Map<string, CachedImageEntry>();
  private readonly listeners = new Set<() => void>();
  private readonly createImage: () => LoadableImage;
  private readonly onEvict: ((url: string) => void) | undefined;
  private clock = 0;

  constructor(options: BoundedImageCacheOptions = {}) {
    this.limit = Math.max(1, options.limit ?? BOOK_VIEWER_CONFIG.preload.cacheLimit);
    this.createImage = options.createImage ?? browserImage;
    this.onEvict = options.onEvict;
  }

  get size(): number {
    return this.entries.size;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }

  private touch(entry: CachedImageEntry): void {
    entry.lastUsed = ++this.clock;
    this.entries.delete(entry.url);
    this.entries.set(entry.url, entry);
  }

  status(url: string): ImageLoadStatus | "idle" {
    return this.entries.get(url)?.status ?? "idle";
  }

  peek(url: string): CachedImageEntry | null {
    const entry = this.entries.get(url);
    if (!entry) return null;
    this.touch(entry);
    return entry;
  }

  private start(url: string): void {
    const entry: CachedImageEntry = {
      url,
      status: "loading",
      image: null,
      lastUsed: 0,
      attempts: 1,
    };
    this.touch(entry);
    this.entries.set(url, entry);
    const image = this.createImage();
    entry.image = image;
    image.decoding = "async";
    image.onload = () => {
      if (this.entries.get(url) !== entry) return;
      entry.status = "loaded";
      this.emit();
    };
    image.onerror = () => {
      if (this.entries.get(url) !== entry) return;
      entry.status = "error";
      this.emit();
    };
    try {
      image.src = url;
    } catch {
      entry.status = "error";
      this.emit();
    }
  }

  /**
   * Load/touch `urls` (ordered, most important first) and keep `keepUrls`
   * pinned while evicting the least-recently-used entries above the bound.
   */
  preload(urls: readonly string[], keepUrls: readonly string[] = urls): void {
    const keep = new Set(keepUrls);
    const ordered = [...new Set(urls)];
    let changed = false;
    for (const url of ordered) {
      const existing = this.entries.get(url);
      if (existing) {
        this.touch(existing);
        continue;
      }
      this.start(url);
      changed = true;
    }
    while (this.entries.size > this.limit) {
      let victim: string | null = null;
      for (const url of this.entries.keys()) {
        if (!keep.has(url)) {
          victim = url;
          break;
        }
      }
      if (!victim) {
        victim = this.entries.keys().next().value ?? null;
      }
      if (!victim) break;
      this.evict(victim);
      changed = true;
    }
    if (changed) this.emit();
  }

  evict(url: string): void {
    const entry = this.entries.get(url);
    if (!entry) return;
    this.entries.delete(url);
    if (entry.image) {
      entry.image.onload = null;
      entry.image.onerror = null;
    }
    this.onEvict?.(url);
    this.emit();
  }

  /** Forget a failed/old entry and load the same URL again. */
  retry(url: string, keepUrls: readonly string[] = [url]): void {
    this.evict(url);
    this.preload([url], keepUrls);
  }

  clear(): void {
    const urls = [...this.entries.keys()];
    for (const url of urls) {
      const entry = this.entries.get(url);
      if (entry?.image) {
        entry.image.onload = null;
        entry.image.onerror = null;
      }
      this.onEvict?.(url);
    }
    this.entries.clear();
    this.emit();
  }
}
