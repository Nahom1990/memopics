import type { ProjectPhoto } from "@/lib/project-client";

export const photoSortKeys = [
  "added",
  "taken",
  "name",
  "used",
  "unused",
  "orientation",
  "quality",
  "resolution",
] as const;

export type PhotoSortKey = (typeof photoSortKeys)[number];
export type PhotoSortDirection = "asc" | "desc";
export type PhotoFilter = "all" | "unused" | "used" | "warnings" | "portrait" | "landscape";

export interface PhotoViewState {
  key: PhotoSortKey;
  direction: PhotoSortDirection;
  filter: PhotoFilter;
}

export const defaultPhotoView: PhotoViewState = {
  key: "added",
  direction: "desc",
  filter: "all",
};

const STORAGE_PREFIX = "luma:images-view:";

const defaultDirections: Record<PhotoSortKey, PhotoSortDirection> = {
  added: "desc",
  taken: "desc",
  name: "asc",
  used: "desc",
  unused: "asc",
  orientation: "asc",
  quality: "asc",
  resolution: "desc",
};

const sortKeys = new Set<string>(photoSortKeys);
const filters = new Set<string>(["all", "unused", "used", "warnings", "portrait", "landscape"]);

export function defaultDirectionFor(key: PhotoSortKey): PhotoSortDirection {
  return defaultDirections[key];
}

export function isMissingDate(value: string | null | undefined): boolean {
  if (!value) return true;
  return Number.isNaN(Date.parse(value));
}

export type PhotoOrientation = "portrait" | "landscape" | "square" | "unknown";

export function photoOrientation(photo: Pick<ProjectPhoto, "width" | "height">): PhotoOrientation {
  if (!photo.width || !photo.height) return "unknown";
  if (photo.width === photo.height) return "square";
  return photo.width > photo.height ? "landscape" : "portrait";
}

export function hasPhotoWarning(photo: ProjectPhoto): boolean {
  return photo.state === "warning" || photo.warnings.length > 0;
}

export function photoPixels(photo: Pick<ProjectPhoto, "width" | "height">): number | null {
  if (!photo.width || !photo.height) return null;
  return photo.width * photo.height;
}

function compareDates(left: string | null, right: string | null): number | "missing" {
  const leftMissing = isMissingDate(left);
  const rightMissing = isMissingDate(right);
  if (leftMissing && rightMissing) return 0;
  if (leftMissing) return "missing";
  if (rightMissing) return "missing";
  return Date.parse(left as string) - Date.parse(right as string);
}

function baseCompare(
  left: ProjectPhoto,
  right: ProjectPhoto,
  key: PhotoSortKey,
  usage: Map<string, number>,
): number | "missing" {
  if (key === "name") {
    return left.filename.localeCompare(right.filename, undefined, {
      numeric: true,
      sensitivity: "base",
    });
  }
  if (key === "added") return compareDates(left.createdAt, right.createdAt);
  if (key === "taken") return compareDates(left.capturedAt, right.capturedAt);
  if (key === "used" || key === "unused") {
    return (usage.get(left.id) ?? 0) - (usage.get(right.id) ?? 0);
  }
  if (key === "orientation") {
    const order: Record<PhotoOrientation, number> = {
      portrait: 0,
      landscape: 1,
      square: 2,
      unknown: 3,
    };
    return order[photoOrientation(left)] - order[photoOrientation(right)];
  }
  if (key === "quality") {
    const warningOrder = Number(hasPhotoWarning(left)) - Number(hasPhotoWarning(right));
    if (warningOrder !== 0) return warningOrder;
    return left.warnings.length - right.warnings.length;
  }
  const leftPixels = photoPixels(left);
  const rightPixels = photoPixels(right);
  if (leftPixels === null && rightPixels === null) return "missing";
  if (leftPixels === null) return "missing";
  if (rightPixels === null) return "missing";
  return leftPixels - rightPixels;
}

export function comparePhotos(
  left: ProjectPhoto,
  right: ProjectPhoto,
  key: PhotoSortKey,
  direction: PhotoSortDirection,
  usage: Map<string, number>,
): number {
  const result = baseCompare(left, right, key, usage);
  // Missing EXIF and resolution sorts always stay at the end, whichever
  // direction the user chose. Quality keeps warnings at the end too.
  if (result === "missing") {
    if (key === "resolution") {
      if (left.width && left.height) return -1;
      if (right.width && right.height) return 1;
    }
    return 0;
  }
  if (result === 0) return 0;
  if (key === "quality") return result;
  return direction === "asc" ? result : -result;
}

function missingLast(left: ProjectPhoto, right: ProjectPhoto, key: PhotoSortKey): number | null {
  if (key !== "taken" && key !== "added" && key !== "resolution") return null;
  const missing = (photo: ProjectPhoto) =>
    key === "resolution"
      ? !photo.width || !photo.height
      : isMissingDate(key === "added" ? photo.createdAt : photo.capturedAt);
  const leftMissing = missing(left);
  const rightMissing = missing(right);
  if (leftMissing && rightMissing) return 0;
  if (leftMissing) return 1;
  if (rightMissing) return -1;
  return null;
}

export function sortPhotos(
  photos: ProjectPhoto[],
  usage: Map<string, number>,
  view: Pick<PhotoViewState, "key" | "direction">,
): ProjectPhoto[] {
  const indexed = photos.map((photo, index) => ({ photo, index }));
  indexed.sort((left, right) => {
    const forced = missingLast(left.photo, right.photo, view.key);
    if (forced !== null) return forced;
    const result = comparePhotos(left.photo, right.photo, view.key, view.direction, usage);
    return result !== 0 ? result : left.index - right.index;
  });
  return indexed.map((entry) => entry.photo);
}

export function filterPhotos(
  photos: ProjectPhoto[],
  usage: Map<string, number>,
  filter: PhotoFilter,
): ProjectPhoto[] {
  if (filter === "all") return photos;
  if (filter === "unused") return photos.filter((photo) => (usage.get(photo.id) ?? 0) === 0);
  if (filter === "used") return photos.filter((photo) => (usage.get(photo.id) ?? 0) > 0);
  if (filter === "warnings") return photos.filter(hasPhotoWarning);
  if (filter === "portrait")
    return photos.filter((photo) => photoOrientation(photo) === "portrait");
  return photos.filter((photo) => photoOrientation(photo) === "landscape");
}

export const photoFilterKeys: PhotoFilter[] = [
  "all",
  "unused",
  "used",
  "warnings",
  "portrait",
  "landscape",
];

export function photoFilterCounts(
  photos: ProjectPhoto[],
  usage: Map<string, number>,
): Record<PhotoFilter, number> {
  return Object.fromEntries(
    photoFilterKeys.map((filter) => [filter, filterPhotos(photos, usage, filter).length]),
  ) as Record<PhotoFilter, number>;
}

export function readPhotoView(projectId: string): PhotoViewState {
  if (typeof window === "undefined") return defaultPhotoView;
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${projectId}`);
    if (!raw) return defaultPhotoView;
    const parsed = JSON.parse(raw) as Partial<PhotoViewState>;
    return {
      key: parsed.key && sortKeys.has(parsed.key) ? parsed.key : defaultPhotoView.key,
      direction:
        parsed.direction === "asc" || parsed.direction === "desc"
          ? parsed.direction
          : defaultPhotoView.direction,
      filter: parsed.filter && filters.has(parsed.filter) ? parsed.filter : defaultPhotoView.filter,
    };
  } catch {
    return defaultPhotoView;
  }
}

export function writePhotoView(projectId: string, view: PhotoViewState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${projectId}`, JSON.stringify(view));
  } catch {
    // Storage can be full or blocked; the current session still works.
  }
}

export function photoViewSortLabelKey(key: PhotoSortKey): string {
  const labels: Record<PhotoSortKey, string> = {
    added: "sortAdded",
    taken: "sortTaken",
    name: "sortName",
    used: "sortMostUsed",
    unused: "sortUnusedFirst",
    orientation: "sortOrientation",
    quality: "sortQuality",
    resolution: "sortResolution",
  };
  return labels[key];
}
