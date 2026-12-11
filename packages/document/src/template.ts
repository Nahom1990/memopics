import { coverWrapMm, getBinding, type ProductConfig } from "@photobook/projects";

import { createId, photoElement, textElement } from "./commands";
import { defaultThemes } from "./create";
import {
  CURRENT_DOCUMENT_VERSION,
  documentSchema,
  type Asset,
  type DocumentElement,
  type PhotoBookDocument,
  type Spread,
  type TemplateDocumentInfo,
  type Theme,
} from "./types";
import { coverGeometry, pagesPerSpread, productFromConfig } from "./units";

export interface TemplateFillPhoto {
  id: string;
  width: number | null;
  height: number | null;
  dpi?: number;
  createdAt?: string | null;
}

export interface CreateTemplateDocumentInput {
  templateId: string;
  name: string;
  config: ProductConfig;
  theme?: Theme;
  now?: string;
}

export interface FillTemplateDocumentInput {
  projectId: string;
  title: string;
  config: ProductConfig;
  photos: TemplateFillPhoto[];
  templateVersion?: number;
  now?: string;
}

export interface TemplateValidationIssue {
  code: string;
  severity: "critical" | "warning" | "info";
  message: string;
  remedy: string;
  elementId?: string;
  spreadId?: string;
}

function templatePages(document: Pick<PhotoBookDocument, "spreads">): number {
  return document.spreads.reduce((total, spread) => total + spread.pages.length, 0);
}

/**
 * Builds an editable template skeleton with explicit photo and text slots.
 * The document uses the same schema as customer books, so template previews,
 * preflight and rendering share one implementation.
 */
export function createTemplateDocument(input: CreateTemplateDocumentInput): PhotoBookDocument {
  const now = input.now ?? new Date().toISOString();
  const product = productFromConfig(input.config);
  const theme = input.theme ?? defaultThemes[0]!;
  const pagesPer = pagesPerSpread({ product });
  const spreadCount = Math.max(1, Math.ceil(product.pageCount / pagesPer));
  const hasEndPapers = getBinding(product.binding).key !== "wireo";
  const spreads: Spread[] = [];
  let photoSlot = 0;
  let textSlot = 0;

  for (let spreadIndex = 0; spreadIndex < spreadCount; spreadIndex += 1) {
    const pageTotal = Math.min(pagesPer, Math.max(1, product.pageCount - spreadIndex * pagesPer));
    const spread: Spread = {
      id: createId("spread"),
      kind: "interior",
      pages: Array.from({ length: pageTotal }, (_, pageIndex) => ({
        id: createId("page"),
        label: `Page ${spreadIndex * pagesPer + pageIndex + 1}`,
        endPaper: false,
        locked: false,
      })),
      background: structuredClone(
        theme.background ?? { type: "color" as const, color: "#fffaf4", opacity: 1 },
      ),
      elements: [],
      locked: false,
    };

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

      photoSlot += 1;
      textSlot += 1;
      const safe = product.safeMm;
      const pageX = pageIndex * product.trimWidthMm;
      const gutter = pageIndex === 0 ? 0 : product.gutterMm / 2;
      const rightGutter = pageIndex === pageTotal - 1 ? 0 : product.gutterMm / 2;
      const frameX = pageX + safe + gutter;
      const frameWidth = Math.max(20, product.trimWidthMm - safe * 2 - gutter - rightGutter);
      const captionHeight = 16;
      const frameHeight = Math.max(20, product.trimHeightMm - safe * 2 - captionHeight - 4);

      spread.elements.push(
        photoElement({
          photoId: null,
          x: frameX,
          y: safe,
          w: frameWidth,
          h: frameHeight,
          z: spread.elements.length,
          templateSlot: "photo",
          templateSlotLabel: `Photo slot ${photoSlot}`,
        }),
        textElement({
          content: spreadIndex === 0 && pageIndex === 0 ? "{{title}}" : "Add a caption",
          x: frameX,
          y: safe + frameHeight + 4,
          w: frameWidth,
          h: captionHeight,
          z: spread.elements.length + 1,
          style: {
            fontFamily: theme.fontPairing.body,
            fontSizePt: 9,
            weight: 500,
            color: theme.textStyles?.caption?.color ?? "#6b5f56",
          },
          templateSlot: "text",
          templateSlotLabel: `Text slot ${textSlot}`,
        }),
      );
    }

    spreads.push(spread);
  }

  const cover: Spread = {
    id: createId("cover"),
    kind: "cover",
    pages: [
      { id: createId("page"), label: "Back cover", endPaper: false, locked: false },
      { id: createId("page"), label: "Spine", endPaper: false, locked: false },
      { id: createId("page"), label: "Front cover", endPaper: false, locked: false },
    ],
    background: {
      type: "color",
      color: theme.accentColors[1] ?? theme.accentColors[0] ?? "#2f4b3f",
      opacity: 1,
    },
    elements: [],
    locked: false,
    spineWidthMm: coverWrapMm({
      size: product.size,
      binding: product.binding,
      pageCount: product.pageCount,
    }).spineMm,
  };

  const draft: PhotoBookDocument = {
    schemaVersion: CURRENT_DOCUMENT_VERSION,
    id: createId("document"),
    projectId: `template:${input.templateId}`,
    revision: 0,
    product,
    theme,
    template: { id: input.templateId, name: input.name.slice(0, 120) },
    cover,
    spreads,
    assets: {},
    milestones: [],
    createdAt: now,
    updatedAt: now,
  };

  const geometry = coverGeometry(draft);
  const front = geometry.frontRect;
  const inset = geometry.safeMm + 8;
  draft.cover.elements.push(
    photoElement({
      photoId: null,
      x: front.x + inset,
      y: front.y + inset,
      w: Math.max(20, front.width - inset * 2),
      h: Math.max(20, front.height - inset * 2 - 64),
      z: 0,
      templateSlot: "photo",
      templateSlotLabel: "Cover photo",
    }),
    textElement({
      content: "{{title}}",
      x: front.x + inset,
      y: front.y + front.height - inset - 48,
      w: Math.max(20, front.width - inset * 2),
      h: 30,
      z: 1,
      style: {
        fontFamily: theme.fontPairing.display,
        fontSizePt: 24,
        weight: 600,
        color: "#fffaf4",
        lineHeight: 1.05,
        verticalAlign: "bottom",
        textStyle: "title",
      },
      templateSlot: "text",
      templateSlotLabel: "Cover title",
    }),
    textElement({
      content: "{{year}}",
      x: front.x + inset,
      y: front.y + front.height - inset - 16,
      w: Math.max(20, front.width - inset * 2),
      h: 14,
      z: 2,
      style: {
        fontFamily: theme.fontPairing.body,
        fontSizePt: 9,
        weight: 500,
        color: "#fffaf4",
        letterSpacingPt: 1.4,
        textStyle: "caption",
      },
      templateSlot: "text",
      templateSlotLabel: "Cover year",
    }),
  );

  return documentSchema.parse(draft);
}

function fillText(
  element: DocumentElement,
  values: { title: string; year: string; date: string },
): DocumentElement {
  if (element.type !== "text") return element;
  const replace = (content: string) =>
    content
      .replaceAll("{{title}}", values.title)
      .replaceAll("{{year}}", values.year)
      .replaceAll("{{date}}", values.date);
  element.content = replace(element.content);
  return element;
}

/**
 * Applies a published template to a new project. Photo slots are filled in
 * document order from a stable photo ordering, and text placeholders are
 * replaced with the project's deterministic values.
 */
export function fillTemplateDocument(
  template: PhotoBookDocument,
  input: FillTemplateDocumentInput,
): PhotoBookDocument {
  const now = input.now ?? new Date().toISOString();
  const draft = structuredClone(template) as PhotoBookDocument;
  draft.id = createId("document");
  draft.projectId = input.projectId;
  draft.revision = 0;
  draft.product = productFromConfig(input.config, template.product.paper);
  draft.createdAt = now;
  draft.updatedAt = now;
  draft.milestones = [];
  draft.assets = {};
  draft.cover.spineWidthMm = coverWrapMm({
    size: draft.product.size,
    binding: draft.product.binding,
    pageCount: draft.product.pageCount,
  }).spineMm;

  const photos = [...input.photos].sort((left, right) => {
    const leftAt = left.createdAt ?? "";
    const rightAt = right.createdAt ?? "";
    if (leftAt !== rightAt) return leftAt.localeCompare(rightAt);
    return left.id.localeCompare(right.id);
  });
  const assets: Record<string, Asset> = {};
  let photoIndex = 0;
  const spreads = [draft.cover, ...draft.spreads];
  for (const spread of spreads) {
    for (const element of spread.elements) {
      if (element.type !== "photo-frame") continue;
      const photo = photos.length > 0 ? photos[photoIndex % photos.length] : undefined;
      if (!photo) {
        element.photoId = null;
        continue;
      }
      photoIndex += 1;
      element.photoId = photo.id;
      assets[photo.id] = {
        photoId: photo.id,
        originalKey: "",
        editKey: "",
        widthPx: Math.max(1, Math.round(photo.width ?? 2000)),
        heightPx: Math.max(1, Math.round(photo.height ?? 1500)),
        ...(photo.dpi && photo.dpi > 0 ? { dpi: photo.dpi } : {}),
      };
    }
  }
  draft.assets = assets;

  const title = input.title.trim().slice(0, 120) || "My photo book";
  const date = new Date(now);
  const values = {
    title,
    year: String(date.getUTCFullYear()),
    date: new Intl.DateTimeFormat("en-CA", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      timeZone: "UTC",
    }).format(date),
  };
  for (const spread of spreads) {
    spread.elements = spread.elements.map((element) => fillText(element, values));
  }

  const info: TemplateDocumentInfo = {
    id: template.template?.id ?? "template",
    name: template.template?.name ?? "Template",
    ...(input.templateVersion ? { version: input.templateVersion } : {}),
  };
  draft.template = info;
  return documentSchema.parse(draft);
}

/** Publish checks that are specific to template documents. */
export function validateTemplateDocument(document: PhotoBookDocument): TemplateValidationIssue[] {
  const issues: TemplateValidationIssue[] = [];
  const spreads = [document.cover, ...document.spreads];
  const ids = new Set<string>();
  let photoSlots = 0;
  let textSlots = 0;
  let lockedDecorations = 0;
  const labels = new Set<string>();

  for (const spread of spreads) {
    ids.add(spread.id);
    for (const page of spread.pages) {
      if (ids.has(page.id)) {
        issues.push({
          code: "duplicate-page-id",
          severity: "critical",
          message: `Page id ${page.id} is duplicated.`,
          remedy: "Recreate the spread so every page has a unique id.",
          spreadId: spread.id,
        });
      }
      ids.add(page.id);
    }
    for (const element of spread.elements) {
      if (ids.has(element.id)) {
        issues.push({
          code: "duplicate-element-id",
          severity: "critical",
          message: `Element id ${element.id} is duplicated.`,
          remedy: "Delete and recreate the duplicated element.",
          spreadId: spread.id,
          elementId: element.id,
        });
      }
      ids.add(element.id);

      if (element.templateSlot === "photo") {
        photoSlots += 1;
        if (element.type !== "photo-frame") {
          issues.push({
            code: "photo-slot-type",
            severity: "critical",
            message: "A photo slot is attached to a non-photo element.",
            remedy: "Clear the slot and mark a photo frame instead.",
            spreadId: spread.id,
            elementId: element.id,
          });
        } else if (element.photoId) {
          issues.push({
            code: "photo-slot-sample",
            severity: "warning",
            message: "A photo slot still contains a sample photo.",
            remedy: "Clear the photo before publishing; customers will fill the slot.",
            spreadId: spread.id,
            elementId: element.id,
          });
        }
      }
      if (element.templateSlot === "text") {
        textSlots += 1;
        if (element.type !== "text") {
          issues.push({
            code: "text-slot-type",
            severity: "critical",
            message: "A text slot is attached to a non-text element.",
            remedy: "Clear the slot and mark a text element instead.",
            spreadId: spread.id,
            elementId: element.id,
          });
        }
      }
      if (element.templateSlotLabel) {
        const key = element.templateSlotLabel.toLowerCase();
        if (labels.has(key)) {
          issues.push({
            code: "duplicate-slot-label",
            severity: "info",
            message: `Slot label “${element.templateSlotLabel}” is reused.`,
            remedy: "Use distinct labels to make auto-fill and review easier.",
            spreadId: spread.id,
            elementId: element.id,
          });
        }
        labels.add(key);
      }
      if (element.locked && !element.templateSlot) lockedDecorations += 1;
    }
  }

  if (photoSlots === 0) {
    issues.push({
      code: "no-photo-slots",
      severity: "critical",
      message: "The template has no photo slots.",
      remedy: "Mark at least one photo frame as a photo slot.",
    });
  }
  if (textSlots === 0) {
    issues.push({
      code: "no-text-slots",
      severity: "warning",
      message: "The template has no editable text slots.",
      remedy: "Mark a title or caption as a text slot, or publish a purely photographic design.",
    });
  }
  const layoutPages = templatePages(document);
  if (layoutPages !== document.product.pageCount) {
    issues.push({
      code: "page-count-mismatch",
      severity: "warning",
      message: `The book declares ${document.product.pageCount} pages but the spreads contain ${layoutPages}.`,
      remedy: "Add or remove spreads so the page count matches the product.",
    });
  }
  if (lockedDecorations === 0) {
    issues.push({
      code: "no-locked-decoration",
      severity: "info",
      message: "No decorative elements are locked.",
      remedy: "Lock brand decoration so customers can only replace photo/text slots.",
    });
  }

  return issues;
}
