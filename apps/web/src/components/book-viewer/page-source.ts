import { coverGeometry, type PhotoBookDocument, type Spread } from "@photobook/document";

import { viewerStateIndex, type ViewerState } from "./state-machine";

export interface ViewerEntry {
  id: string;
  kind: "front" | "spread" | "back";
  state: ViewerState;
  spread: Spread;
  spreadIndex: number | null;
  face: "front" | "back" | null;
}

export interface PageContentSummary {
  texts: string[];
  photoCount: number;
  shapeCount: number;
  stickerCount: number;
  qrCodeCount: number;
}

/** Logical page sequence: front cover, interior spreads, back cover. */
export function buildViewerEntries(document: PhotoBookDocument): ViewerEntry[] {
  const entries: ViewerEntry[] = [
    {
      id: "front-cover",
      kind: "front",
      state: { kind: "front" },
      spread: document.cover,
      spreadIndex: null,
      face: "front",
    },
    ...document.spreads.map((spread, index) => ({
      id: `spread-${index}`,
      kind: "spread" as const,
      state: { kind: "spread" as const, index },
      spread,
      spreadIndex: index,
      face: null,
    })),
    {
      id: "back-cover",
      kind: "back",
      state: { kind: "back" },
      spread: document.cover,
      spreadIndex: null,
      face: "back" as const,
    },
  ];
  return entries;
}

export function entryForState(
  entries: readonly ViewerEntry[],
  state: ViewerState,
  spreadCount: number,
): ViewerEntry {
  const index = viewerStateIndex(state, spreadCount);
  return entries[Math.max(0, Math.min(entries.length - 1, index))] ?? entries[0]!;
}

export function preloadEntries(
  entries: readonly ViewerEntry[],
  currentState: ViewerState,
  spreadCount: number,
  radius = 2,
): ViewerEntry[] {
  const center = viewerStateIndex(currentState, spreadCount);
  const result: ViewerEntry[] = [];
  for (let offset = -radius; offset <= radius; offset += 1) {
    const entry = entries[center + offset];
    if (entry) result.push(entry);
  }
  return result;
}

function inCoverFace(
  document: PhotoBookDocument,
  spread: Spread,
  face: "front" | "back",
  x: number,
  y: number,
): boolean {
  if (spread.kind !== "cover") return true;
  const cover = coverGeometry(document);
  const rect = face === "front" ? cover.frontRect : cover.backRect;
  return x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height;
}

export function photoIdsForSpread(
  document: PhotoBookDocument,
  spread: Spread,
  face: "front" | "back" | null = null,
): string[] {
  const ids = new Set<string>();
  for (const element of spread.elements) {
    if (element.type !== "photo-frame" || !element.photoId) continue;
    if (
      face &&
      !inCoverFace(document, spread, face, element.x + element.w / 2, element.y + element.h / 2)
    ) {
      continue;
    }
    ids.add(element.photoId);
  }
  return [...ids];
}

export function photoIdsForEntry(document: PhotoBookDocument, entry: ViewerEntry): string[] {
  return photoIdsForSpread(document, entry.spread, entry.face);
}

export function contentSummaryForSpread(
  document: PhotoBookDocument,
  spread: Spread,
  face: "front" | "back" | null = null,
): PageContentSummary {
  const summary: PageContentSummary = {
    texts: [],
    photoCount: 0,
    shapeCount: 0,
    stickerCount: 0,
    qrCodeCount: 0,
  };
  for (const element of spread.elements) {
    if (
      face &&
      !inCoverFace(document, spread, face, element.x + element.w / 2, element.y + element.h / 2)
    ) {
      continue;
    }
    if (element.type === "text") {
      const text = element.content.trim();
      if (text) summary.texts.push(text);
    } else if (element.type === "photo-frame") {
      summary.photoCount += 1;
    } else if (element.type === "shape") {
      summary.shapeCount += 1;
    } else if (element.type === "sticker") {
      summary.stickerCount += 1;
    } else if (element.type === "qr-code") {
      summary.qrCodeCount += 1;
    }
  }
  return summary;
}

export function entryPhotoIds(document: PhotoBookDocument, entry: ViewerEntry): string[] {
  return photoIdsForEntry(document, entry);
}
