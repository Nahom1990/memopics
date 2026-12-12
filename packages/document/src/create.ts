import { coverWrapMm, getBinding, getSize, type ProductConfig } from "@photobook/projects";

import { createId, photoElement, textElement } from "./commands";
import {
  CURRENT_DOCUMENT_VERSION,
  type Asset,
  type Page,
  type PhotoBookDocument,
  type Spread,
  type Theme,
  documentSchema,
} from "./types";
import { coverGeometry, pagesPerSpread, productFromConfig } from "./units";

export interface StarterPhoto {
  id: string;
  width: number | null;
  height: number | null;
  dpi?: number;
}

export interface CreateDocumentInput {
  projectId: string;
  title: string;
  config: ProductConfig;
  photos: StarterPhoto[];
  theme?: Theme;
  now?: string;
}

export const defaultThemes: Theme[] = [
  {
    id: "minimal",
    accentColors: ["#b85c38", "#2f4b3f", "#e7d8c9"],
    fontPairing: { display: "Fraunces", body: "Manrope", ethiopic: "Noto Sans Ethiopic" },
    background: { type: "color", color: "#fffaf4", opacity: 1 },
    textStyles: {
      title: { fontSizePt: 30, weight: 600, color: "#2f2a27", lineHeight: 1.05 },
      subtitle: { fontSizePt: 15, weight: 500, color: "#6b5f56", letterSpacingPt: 1.2 },
      body: { fontSizePt: 11, weight: 400, color: "#3c3530", lineHeight: 1.45 },
      caption: { fontSizePt: 8, weight: 500, color: "#7a6d63", letterSpacingPt: 0.8 },
    },
    stickerIds: ["sun", "leaf", "heart"],
  },
  {
    id: "bold",
    accentColors: ["#1d4ed8", "#f59e0b", "#111827"],
    fontPairing: { display: "Fraunces", body: "Manrope", ethiopic: "Noto Sans Ethiopic" },
    background: { type: "color", color: "#101827", opacity: 1 },
    textStyles: {
      title: { fontSizePt: 34, weight: 800, color: "#fff7ed", lineHeight: 0.98 },
      subtitle: { fontSizePt: 14, weight: 700, color: "#fbbf24", letterSpacingPt: 2.4 },
      body: { fontSizePt: 11, weight: 500, color: "#e5e7eb", lineHeight: 1.4 },
      caption: { fontSizePt: 8, weight: 700, color: "#93c5fd", letterSpacingPt: 1.2 },
    },
    stickerIds: ["star", "bolt", "wave"],
  },
  {
    id: "creative",
    accentColors: ["#be185d", "#0f766e", "#f5d0a9"],
    fontPairing: { display: "Fraunces", body: "Manrope", ethiopic: "Noto Sans Ethiopic" },
    background: {
      type: "pattern",
      patternId: "confetti",
      color: "#f8d9c8",
      opacity: 0.35,
      scale: 1,
    },
    textStyles: {
      title: { fontSizePt: 28, weight: 700, color: "#831843", lineHeight: 1.02 },
      subtitle: { fontSizePt: 14, weight: 600, color: "#0f766e", letterSpacingPt: 1.6 },
      body: { fontSizePt: 11, weight: 400, color: "#3f3a36", lineHeight: 1.5 },
      caption: { fontSizePt: 8, weight: 600, color: "#9d174d", letterSpacingPt: 0.6 },
    },
    stickerIds: ["camera", "mountain", "flower"],
  },
];

export function createPage(label?: string): Page {
  return { id: createId("page"), label, endPaper: false, locked: false };
}

export function createSpread(pageCount = 2): Spread {
  return {
    id: createId("spread"),
    kind: "interior",
    pages: Array.from({ length: pageCount }, (_, index) => createPage(`Page ${index + 1}`)),
    background: { type: "color", color: "#fffaf4", opacity: 1 },
    elements: [],
    locked: false,
    templateType: "interior",
    repeatable: false,
    minRepeats: 0,
    maxRepeats: 1,
    optional: false,
  };
}

function starterPhotos(input: CreateDocumentInput): StarterPhoto[] {
  return input.photos.filter((photo) => (photo.width ?? 0) > 0 && (photo.height ?? 0) > 0);
}

export function createStarterDocument(input: CreateDocumentInput): PhotoBookDocument {
  const now = input.now ?? new Date().toISOString();
  const product = productFromConfig(input.config);
  const size = getSize(input.config.size);
  const pagesPer = pagesPerSpread({ product });
  const spreadCount = Math.max(1, Math.ceil(product.pageCount / pagesPer));
  const photos = starterPhotos(input);
  const theme: Theme = input.theme ?? defaultThemes[0]!;
  const assets: Record<string, Asset> = {};

  for (const photo of photos) {
    assets[photo.id] = {
      photoId: photo.id,
      originalKey: "",
      editKey: "",
      widthPx: photo.width ?? 1,
      heightPx: photo.height ?? 1,
      dpi: photo.dpi,
    };
  }

  const spreads: Spread[] = [];
  const hasEndPapers = product.binding !== "wireo";
  let photoIndex = 0;
  for (let spreadIndex = 0; spreadIndex < spreadCount; spreadIndex += 1) {
    const pageTotal = Math.min(pagesPer, Math.max(1, product.pageCount - spreadIndex * pagesPer));
    const spread = createSpread(pageTotal);
    spread.id = createId("spread");
    if (theme.background) spread.background = structuredClone(theme.background);
    const safe = size.safeMm;
    const gutter = size.gutterMm / 2;

    for (let pageIndex = 0; pageIndex < pageTotal; pageIndex += 1) {
      const page = spread.pages[pageIndex]!;
      const isEndPaper =
        hasEndPapers &&
        ((spreadIndex === 0 && pageIndex === 0) ||
          (spreadIndex === spreadCount - 1 && pageIndex === pageTotal - 1));
      if (isEndPaper) {
        page.endPaper = true;
        page.label = "End paper";
        continue;
      }
      const photo = photos[photoIndex];
      if (!photo) continue;
      photoIndex += 1;
      const pageX = pageIndex * size.trimWidthMm;
      const leftInset = pageIndex === 0 ? safe : safe + gutter;
      const rightInset = pageIndex === pageTotal - 1 ? safe : safe + gutter;
      const frameWidth = size.trimWidthMm - leftInset - rightInset;
      const frameHeight = size.trimHeightMm - safe * 2;
      spread.elements.push(
        photoElement({
          id: createId("photo"),
          photoId: photo.id,
          x: pageX + leftInset,
          y: safe,
          w: Math.max(20, frameWidth),
          h: Math.max(20, frameHeight),
          z: spread.elements.length,
        }),
      );
    }
    spreads.push(spread);
  }

  const frontPage = createPage("Front cover");
  const spinePage = createPage("Spine");
  const backPage = createPage("Back cover");
  const cover: Spread = {
    id: createId("cover"),
    kind: "cover",
    pages: [backPage, spinePage, frontPage],
    background: {
      type: "color",
      color: theme.accentColors[1] ?? theme.accentColors[0] ?? "#2f4b3f",
      opacity: 1,
    },
    elements: [],
    locked: false,
    templateType: "cover",
    repeatable: false,
    minRepeats: 0,
    maxRepeats: 1,
    optional: false,
    spineWidthMm: coverWrapMm({
      size: product.size,
      binding: product.binding,
      pageCount: product.pageCount,
    }).spineMm,
  };

  const draft: PhotoBookDocument = {
    schemaVersion: CURRENT_DOCUMENT_VERSION,
    id: createId("document"),
    projectId: input.projectId,
    revision: 0,
    product,
    theme,
    cover,
    spreads,
    assets,
    milestones: [],
    createdAt: now,
    updatedAt: now,
  };

  const geometry = coverGeometry(draft);
  const coverPhoto =
    photos.find(
      (photo) =>
        !spreads.some((spread) =>
          spread.elements.some(
            (element) => element.type === "photo-frame" && element.photoId === photo.id,
          ),
        ),
    ) ?? photos[0];
  if (coverPhoto) {
    draft.cover.elements.push(
      photoElement({
        id: createId("photo"),
        photoId: coverPhoto.id,
        x: geometry.frontRect.x + geometry.bleedMm,
        y: geometry.frontRect.y + geometry.bleedMm,
        w: geometry.frontRect.width - geometry.bleedMm * 2,
        h: geometry.frontRect.height - geometry.bleedMm * 2,
        z: 0,
      }),
    );
  }

  const title = input.title.trim().slice(0, 80);
  if (title) {
    draft.cover.elements.push(
      textElement({
        id: createId("text"),
        content: title,
        x: geometry.frontRect.x + geometry.safeMm + 8,
        y: geometry.frontRect.y + geometry.frontRect.height - geometry.safeMm - 28,
        w: Math.max(20, geometry.frontRect.width - geometry.safeMm * 2 - 16),
        h: 18,
        style: {
          fontFamily: theme.fontPairing.display,
          fontSizePt: 22,
          weight: 600,
          color: "#fffaf4",
          align: "left",
          italic: false,
          lineHeight: 1.1,
          letterSpacingPt: 0,
          verticalAlign: "bottom",
          textStyle: "title",
          shadow: false,
          autoFit: false,
        },
        z: 1,
      }),
    );
  }

  draft.cover.elements = draft.cover.elements.map((element, index) => ({
    ...element,
    z: index,
  }));

  return documentSchema.parse(draft);
}

export function blankSpreadFor(document: PhotoBookDocument, afterSpreadId?: string): Spread {
  const pages = pagesPerSpread(document);
  const spread = createSpread(pages);
  const binding = getBinding(document.product.binding);
  spread.background = { type: "color", color: "#fffaf4", opacity: 1 };
  if (binding.pageModel === "single") {
    spread.pages = [createPage("Page")];
  }
  if (afterSpreadId) {
    const index = document.spreads.findIndex((entry) => entry.id === afterSpreadId);
    if (index >= 0) return { ...spread, id: createId("spread") };
  }
  return spread;
}
