const MAX_CACHED_PREVIEWS = 12;

const loaded = new Map<string, HTMLImageElement>();
const inFlight = new Map<string, Promise<HTMLImageElement>>();

export function peekPreviewImage(url: string | null | undefined): HTMLImageElement | null {
  if (!url) return null;
  const image = loaded.get(url);
  if (!image) return null;
  // Touch the entry so the bounded cache evicts least-recently-used URLs.
  loaded.delete(url);
  loaded.set(url, image);
  return image;
}

export function loadPreviewImage(url: string): Promise<HTMLImageElement> {
  const cached = peekPreviewImage(url);
  if (cached) return Promise.resolve(cached);
  const pending = inFlight.get(url);
  if (pending) return pending;
  const promise = new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.decoding = "async";
    image.onload = () => {
      inFlight.delete(url);
      loaded.set(url, image);
      while (loaded.size > MAX_CACHED_PREVIEWS) {
        const oldest = loaded.keys().next().value;
        if (typeof oldest === "string") loaded.delete(oldest);
      }
      resolve(image);
    };
    image.onerror = () => {
      inFlight.delete(url);
      reject(new Error("The preview image could not be loaded."));
    };
    image.src = url;
  });
  inFlight.set(url, promise);
  return promise;
}

export function clearPreviewImage(url: string | null | undefined): void {
  if (!url) return;
  loaded.delete(url);
  inFlight.delete(url);
}

export function clearPreviewCache(): void {
  loaded.clear();
  inFlight.clear();
}
