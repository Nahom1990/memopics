import { coverWrapMm } from "@photobook/projects";

import { createId } from "./commands";
import type {
  Asset,
  PhotoBookDocument,
  PhotoFrameElement,
  Spread,
  TemplatePhotoSlot,
  TemplateTextSlot,
} from "./types";
import { documentSchema } from "./types";

export interface AutofillPhoto {
  id: string;
  width: number | null;
  height: number | null;
  /** EXIF capture time when available. */
  capturedAt?: string | null;
  /** Upload order fallback. */
  createdAt?: string | null;
  /** Laplacian variance; higher is sharper. */
  blurScore?: number | null;
  warnings?: Array<{ code: string }> | number;
  dpi?: number;
  faceBoxes?: unknown[];
}

export interface AutofillOptions {
  title: string;
  /** "manual" leaves photo slots empty so the customer can place photos. */
  mode?: "auto" | "manual";
  /** Optional explicit place name; defaults to the project title. */
  place?: string | null;
  /** Optional ISO range override; otherwise derived from photo capture dates. */
  dateRange?: string | null;
  now?: string;
  /** Minimum interior spreads to keep when optional pages are removed. */
  minPages?: number;
}

export interface AutofillWarning {
  code:
    | "not-enough-photos"
    | "empty-required-slot"
    | "duplicate-photo"
    | "no-photos"
    | "low-resolution";
  message: string;
}

export interface AutofillResult {
  document: PhotoBookDocument;
  usedPhotoIds: string[];
  unusedPhotoIds: string[];
  warnings: AutofillWarning[];
  duplicatedSpreads: number;
  removedSpreads: number;
}

function captureTime(photo: AutofillPhoto): string {
  return photo.capturedAt ?? photo.createdAt ?? "";
}

function aspectRatio(photo: AutofillPhoto): number | null {
  if (!photo.width || !photo.height) return null;
  return photo.width / photo.height;
}

export function photoOrientation(photo: AutofillPhoto): "portrait" | "landscape" | "square" | null {
  const ratio = aspectRatio(photo);
  if (!ratio) return null;
  if (ratio > 1.12) return "landscape";
  if (ratio < 0.89) return "portrait";
  return "square";
}

function slotAspect(frame: PhotoFrameElement): number {
  return frame.w / Math.max(0.001, frame.h);
}

export function photoQuality(photo: AutofillPhoto): number {
  const pixels = (photo.width ?? 0) * (photo.height ?? 0);
  const megapixels = pixels / 1_000_000;
  const resolution = Math.min(1, megapixels / 18);
  const sharpness = Math.min(1, Math.max(0, (photo.blurScore ?? 40) / 180));
  const warningCount =
    typeof photo.warnings === "number" ? photo.warnings : (photo.warnings?.length ?? 0);
  const penalty = Math.min(0.8, warningCount * 0.12);
  return Math.max(0, resolution * 0.55 + sharpness * 0.45 - penalty);
}

function closestAspect(photo: AutofillPhoto, target: number): number {
  const ratio = aspectRatio(photo);
  if (!ratio) return 0;
  return Math.abs(Math.log(ratio / target));
}

function sortChronologically(photos: AutofillPhoto[]): AutofillPhoto[] {
  return [...photos].sort((left, right) => {
    const byDate = captureTime(left).localeCompare(captureTime(right));
    return byDate !== 0 ? byDate : left.id.localeCompare(right.id);
  });
}

interface SlotRef {
  spreadIndex: number;
  elementIndex: number;
  frame: PhotoFrameElement;
  config: TemplatePhotoSlot;
  spread: Spread;
}

function collectSlots(document: PhotoBookDocument): SlotRef[] {
  const spreads = [document.cover, ...document.spreads];
  const slots: SlotRef[] = [];
  spreads.forEach((spread, spreadIndex) => {
    spread.elements.forEach((element, elementIndex) => {
      if (element.type !== "photo-frame" || element.templateSlot !== "photo") return;
      slots.push({
        spreadIndex,
        elementIndex,
        frame: element,
        spread,
        config:
          element.templatePhotoSlot ??
          ({
            orientation: "any",
            role: "standard",
            priority: 0,
            mayBeEmpty: true,
            samplePhotoId: null,
            sampleAssetId: null,
          } satisfies TemplatePhotoSlot),
      });
    });
  });
  return slots;
}

function cloneSpread(spread: Spread): Spread {
  return {
    ...structuredClone(spread),
    id: createId("spread"),
    pages: spread.pages.map((page) => ({ ...page, id: createId("page") })),
    elements: spread.elements.map((element) => ({
      ...structuredClone(element),
      id: createId(element.type === "photo-frame" ? "photo" : element.type),
      ...(element.type === "photo-frame" ? { photoId: null } : {}),
    })),
  };
}

function pageTotal(document: PhotoBookDocument): number {
  return document.spreads.reduce((total, spread) => total + spread.pages.length, 0);
}

function syncProductPageCount(document: PhotoBookDocument): void {
  const count = pageTotal(document);
  document.product.pageCount = count;
  document.cover.spineWidthMm = coverWrapMm({
    size: document.product.size,
    binding: document.product.binding,
    pageCount: count,
  }).spineMm;
}

function repeatSpreadsForPhotos(
  document: PhotoBookDocument,
  photos: AutofillPhoto[],
  minPages = 0,
): { duplicated: number; removed: number } {
  let slots = collectSlots(document).length;
  let duplicated = 0;
  if (photos.length > slots) {
    // Duplicate repeatable spreads in document order until every extra photo has
    // a likely home, respecting each spread's maxRepeats.
    for (let index = 0; index < document.spreads.length; index += 1) {
      const spread = document.spreads[index]!;
      if (!spread.repeatable) continue;
      const copies = Math.min(
        Math.max(0, spread.maxRepeats - 1),
        Math.ceil((photos.length - slots) / Math.max(1, collectSpreadSlots(spread))),
      );
      for (let copy = 0; copy < copies; copy += 1) {
        const clone = cloneSpread(spread);
        document.spreads.splice(index + copy + 1, 0, clone);
        slots += collectSpreadSlots(clone);
        duplicated += 1;
      }
      index += copies;
      if (slots >= photos.length) break;
    }
  }

  let removed = 0;
  if (photos.length < slots) {
    const minInterior = 1;
    const minPageCount = Math.max(0, minPages);
    let pages = pageTotal(document);
    for (let index = document.spreads.length - 1; index >= 0; index -= 1) {
      if (document.spreads.length <= minInterior) break;
      const spread = document.spreads[index]!;
      if (!spread.optional) continue;
      const removedPages = spread.pages.length;
      if (pages - removedPages < minPageCount) continue;
      const removedSlots = collectSpreadSlots(spread);
      if (slots - removedSlots < photos.length) continue;
      document.spreads.splice(index, 1);
      pages -= removedPages;
      slots -= removedSlots;
      removed += 1;
      if (slots <= photos.length) break;
    }
  }
  if (duplicated > 0 || removed > 0) syncProductPageCount(document);
  return { duplicated, removed };
}

function collectSpreadSlots(spread: Spread): number {
  return spread.elements.filter(
    (element) => element.type === "photo-frame" && element.templateSlot === "photo",
  ).length;
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: "UTC",
  }).format(date);
}

function photoDateRange(photos: AutofillPhoto[]): string | null {
  const dates = photos
    .map((photo) => captureTime(photo))
    .filter(Boolean)
    .map((value) => new Date(value))
    .filter((date) => !Number.isNaN(date.getTime()))
    .sort((left, right) => left.getTime() - right.getTime());
  const first = dates[0];
  const last = dates.at(-1);
  if (!first || !last) return null;
  return `${formatDate(first.toISOString())} – ${formatDate(last.toISOString())}`;
}

export interface TemplateTextValues {
  title: string;
  year: string;
  date: string;
  dateRange: string;
  place: string;
}

export function templateTextValues(input: {
  title: string;
  now?: string | undefined;
  place?: string | null | undefined;
  dateRange?: string | null | undefined;
}): TemplateTextValues {
  const now = input.now ?? new Date().toISOString();
  const date = new Date(now);
  const title = input.title.trim().slice(0, 120) || "My photo book";
  const formattedDate = formatDate(now);
  return {
    title,
    year: String(date.getUTCFullYear()),
    date: formattedDate,
    dateRange: input.dateRange ?? formattedDate,
    place: input.place?.trim() || title,
  };
}

export function applyTemplateText(
  element: {
    type: string;
    content?: string;
    style?: { autoFit: boolean };
    templateTextSlot?: TemplateTextSlot | null;
  },
  values: TemplateTextValues,
): void {
  if (element.type !== "text" || element.content === undefined) return;
  const replace = (content: string) => {
    const pairs: Array<[string, string]> = [
      ["title", values.title],
      ["year", values.year],
      ["date", values.date],
      ["date_range", values.dateRange],
      ["place", values.place],
    ];
    let next = content;
    for (const [key, value] of pairs) {
      next = next
        .replace(new RegExp(`\\{\\{\\s*${key}\\s*\\}\\}`, "g"), value)
        .replace(new RegExp(`\\{\\s*${key}\\s*\\}`, "g"), value);
    }
    return next;
  };
  const original = element.content;
  element.content = replace(original);
  const field = element.templateTextSlot?.field;
  if (
    field &&
    field !== "custom" &&
    !/\{\{?\s*(title|year|date|date_range|place)\s*\}?\}/.test(original)
  ) {
    const dynamic =
      field === "title"
        ? values.title
        : field === "date"
          ? values.date
          : field === "date_range"
            ? values.dateRange
            : field === "place"
              ? values.place
              : null;
    if (dynamic) element.content = dynamic;
  }
  if (element.templateTextSlot?.autoFit && element.style) element.style.autoFit = true;
}

/**
 * Deterministic, rule-based fill. It never calls an AI service. Photos are
 * ordered by capture/upload date; hero and cover slots use the best quality
 * candidates; orientation is matched before aspect fallback.
 */
export function autofillDocument(
  source: PhotoBookDocument,
  photos: AutofillPhoto[],
  options: AutofillOptions,
): AutofillResult {
  const document = structuredClone(source) as PhotoBookDocument;
  const warnings: AutofillWarning[] = [];
  const chronological = sortChronologically(photos).filter((photo) => photo.id);
  if (chronological.length === 0) {
    warnings.push({ code: "no-photos", message: "No ready photos are available to place." });
  }

  const repeat = repeatSpreadsForPhotos(document, chronological, options.minPages);
  const slots = collectSlots(document);
  const used = new Set<string>();
  const assets: Record<string, Asset> = {};
  let duplicateCount = 0;

  if (options.mode !== "manual") {
    const orderedSlots = [...slots].sort((left, right) => {
      const priority = (slot: SlotRef) =>
        (slot.config.role === "hero" ? 100 : slot.config.role === "detail" ? 20 : 50) +
        slot.config.priority;
      const byPriority = priority(right) - priority(left);
      if (byPriority !== 0) return byPriority;
      return left.spreadIndex - right.spreadIndex || left.elementIndex - right.elementIndex;
    });

    for (const slot of orderedSlots) {
      let candidates = chronological.filter((photo) => !used.has(photo.id));
      if (candidates.length === 0 && chronological.length > 0) {
        candidates = chronological;
      }
      if (candidates.length === 0) {
        if (!slot.config.mayBeEmpty) {
          warnings.push({
            code: "empty-required-slot",
            message: `A required photo slot “${slot.frame.templateSlotLabel ?? "photo"}” is empty.`,
          });
        }
        continue;
      }
      const orientation = slot.config.orientation;
      const matching =
        orientation === "any"
          ? candidates
          : candidates.filter((photo) => photoOrientation(photo) === orientation);
      let pool = matching.length > 0 ? matching : candidates;
      if (matching.length === 0 && orientation !== "any") {
        pool = [...pool].sort(
          (left, right) =>
            closestAspect(left, slotAspect(slot.frame)) -
            closestAspect(right, slotAspect(slot.frame)),
        );
      }
      const isHero = slot.config.role === "hero";
      const ordered = isHero
        ? [...pool].sort((left, right) => {
            const byScore = photoQuality(right) - photoQuality(left);
            return byScore !== 0 ? byScore : captureTime(left).localeCompare(captureTime(right));
          })
        : [...pool].sort((left, right) => {
            const byDate = captureTime(left).localeCompare(captureTime(right));
            return byDate !== 0 ? byDate : left.id.localeCompare(right.id);
          });
      const photo = ordered[0];
      if (!photo) continue;
      if (used.has(photo.id)) duplicateCount += 1;
      used.add(photo.id);
      slot.frame.photoId = photo.id;
      slot.frame.templatePhotoSlot = slot.config;
      assets[photo.id] = {
        photoId: photo.id,
        originalKey: "",
        editKey: "",
        widthPx: Math.max(1, Math.round(photo.width ?? 2000)),
        heightPx: Math.max(1, Math.round(photo.height ?? 1500)),
        ...(photo.dpi && photo.dpi > 0 ? { dpi: photo.dpi } : {}),
      };
    }

    if (chronological.length > 0 && used.size < Math.min(chronological.length, slots.length)) {
      warnings.push({
        code: "not-enough-photos",
        message: "There are fewer ready photos than photo slots. Some slots were left empty.",
      });
    }
    if (duplicateCount > 0) {
      warnings.push({
        code: "duplicate-photo",
        message: "Some photos were reused because there were not enough photos for every slot.",
      });
    }
    const lowResolution = chronological.filter(
      (photo) => (photo.width ?? 0) * (photo.height ?? 0) < 2_000_000,
    ).length;
    if (lowResolution > 0) {
      warnings.push({
        code: "low-resolution",
        message: `${lowResolution} photo${lowResolution === 1 ? "" : "s"} may be soft at the largest print size.`,
      });
    }
  }

  const now = options.now ?? new Date().toISOString();
  const values = templateTextValues({
    title: options.title,
    now,
    place: options.place,
    dateRange: options.dateRange ?? photoDateRange(chronological),
  });
  for (const spread of [document.cover, ...document.spreads]) {
    for (const element of spread.elements) applyTemplateText(element, values);
  }

  document.assets = assets;
  const usedIds = [...used];
  return {
    document: documentSchema.parse(document),
    usedPhotoIds: usedIds,
    unusedPhotoIds: chronological.filter((photo) => !used.has(photo.id)).map((photo) => photo.id),
    warnings,
    duplicatedSpreads: repeat.duplicated,
    removedSpreads: repeat.removed,
  };
}
