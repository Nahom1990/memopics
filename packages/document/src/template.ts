import { coverWrapMm, getBinding, type ProductConfig } from "@photobook/projects";
import { preflight } from "./preflight";

import {
  applyTemplateText,
  autofillDocument,
  templateTextValues,
  type AutofillPhoto,
  type AutofillResult,
} from "./autofill";
import { createId, photoElement, textElement } from "./commands";
import { defaultThemes } from "./create";
import {
  CURRENT_DOCUMENT_VERSION,
  documentSchema,
  type PhotoBookDocument,
  type Spread,
  type TemplateDocumentInfo,
  type Theme,
} from "./types";
import { coverGeometry, pagesPerSpread, productFromConfig } from "./units";

export type TemplateFillPhoto = AutofillPhoto;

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
  mode?: "auto" | "manual";
  place?: string | null;
  dateRange?: string | null;
  minPages?: number;
}

export interface TemplatePreviewDocumentInput {
  title: string;
  templateVersion?: number | undefined;
  now?: string | undefined;
  place?: string | null | undefined;
  dateRange?: string | null | undefined;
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
      templateType:
        spreadIndex === 0 ? "title" : spreadIndex === spreadCount - 1 ? "closing" : "grid",
      repeatable: spreadIndex > 1 && spreadIndex < spreadCount - 1,
      minRepeats: 0,
      maxRepeats: 6,
      optional: spreadIndex > 1 && spreadIndex < spreadCount - 1,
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
          templatePhotoSlot: {
            orientation: "any",
            role: "standard",
            priority: photoSlot,
            mayBeEmpty: false,
            samplePhotoId: null,
            sampleAssetId: null,
          },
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
          templateTextSlot: {
            prompt: "Add a caption",
            maxChars: 120,
            field: "caption",
            autoFit: false,
          },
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
  const spine = geometry.spineRect;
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
      templatePhotoSlot: {
        orientation: "landscape",
        role: "hero",
        priority: 99,
        mayBeEmpty: false,
        samplePhotoId: null,
        sampleAssetId: null,
      },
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
      templateTextSlot: { prompt: "Book title", maxChars: 80, field: "title", autoFit: true },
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
      templateTextSlot: { prompt: "Year", maxChars: 20, field: "date", autoFit: false },
    }),
  );

  if (spine.width > 0) {
    const thickness = Math.max(4, Math.min(spine.width - 1, spine.width * 0.55));
    const length = Math.max(24, spine.height - geometry.safeMm * 2 - 8);
    draft.cover.elements.push(
      textElement({
        content: "{{title}}",
        x: spine.x + spine.width / 2 + thickness / 2,
        y: spine.y + spine.height / 2 - length / 2,
        w: length,
        h: thickness,
        z: 3,
        rotation: 90,
        style: {
          fontFamily: theme.fontPairing.display,
          fontSizePt: Math.max(8, Math.min(24, thickness * 1.6)),
          weight: 600,
          color: "#fffaf4",
          align: "center",
          verticalAlign: "middle",
          textStyle: "title",
        },
        templateSlot: "text",
        templateSlotLabel: "Spine title",
        templateTextSlot: {
          prompt: "Book title for the spine",
          maxChars: 80,
          field: "title",
          autoFit: true,
        },
      }),
    );
  }

  return documentSchema.parse(draft);
}

export function fillTemplateDocumentResult(
  template: PhotoBookDocument,
  input: FillTemplateDocumentInput,
): AutofillResult {
  const now = input.now ?? new Date().toISOString();
  const base = structuredClone(template) as PhotoBookDocument;
  base.id = createId("document");
  base.projectId = input.projectId;
  base.revision = 0;
  base.product = productFromConfig(input.config, template.product.paper);
  base.createdAt = now;
  base.updatedAt = now;
  base.milestones = [];
  // Sample photos are authoring aids. They are registered as template assets
  // and must never be copied into a customer's photo library or rendered in
  // their book, even when the customer has no photos yet.
  const templateAssetKeys = new Set(
    Object.entries(base.assets)
      .filter(([, asset]) => Boolean(asset.templateAssetId))
      .map(([key]) => key),
  );
  base.assets = {};
  for (const spread of [base.cover, ...base.spreads]) {
    for (const element of spread.elements) {
      if (element.type !== "photo-frame") continue;
      if (element.photoId && templateAssetKeys.has(element.photoId)) element.photoId = null;
      if (element.templatePhotoSlot) {
        element.templatePhotoSlot = {
          ...element.templatePhotoSlot,
          samplePhotoId: null,
          sampleAssetId: null,
        };
      }
    }
  }
  base.cover.spineWidthMm = coverWrapMm({
    size: base.product.size,
    binding: base.product.binding,
    pageCount: base.product.pageCount,
  }).spineMm;

  const result = autofillDocument(base, input.photos, {
    title: input.title,
    mode: input.mode ?? "auto",
    place: input.place ?? null,
    dateRange: input.dateRange ?? null,
    now,
    ...(input.minPages ? { minPages: input.minPages } : {}),
  });
  const info: TemplateDocumentInfo = {
    id: template.template?.id ?? "template",
    name: template.template?.name ?? "Template",
    ...(input.templateVersion ? { version: input.templateVersion } : {}),
  };
  result.document.template = info;
  return { ...result, document: documentSchema.parse(result.document) };
}

/** Applies a published template to a new project with deterministic auto-fill. */
export function fillTemplateDocument(
  template: PhotoBookDocument,
  input: FillTemplateDocumentInput,
): PhotoBookDocument {
  return fillTemplateDocumentResult(template, input).document;
}

/**
 * Prepares a published template for the read-only storefront preview.
 * Unlike customer project creation this keeps the authored spreads, optional
 * pages and template sample photo references intact; it only resolves display
 * text placeholders for the preview.
 */
export function prepareTemplatePreviewDocument(
  template: PhotoBookDocument,
  input: TemplatePreviewDocumentInput,
): PhotoBookDocument {
  const now = input.now ?? new Date().toISOString();
  const next = structuredClone(template) as PhotoBookDocument;
  const values = templateTextValues({
    title: input.title,
    now,
    place: input.place,
    dateRange: input.dateRange,
  });
  for (const spread of [next.cover, ...next.spreads]) {
    for (const element of spread.elements) {
      if (element.type === "photo-frame" && !element.photoId) {
        const sampleId =
          element.templatePhotoSlot?.samplePhotoId ?? element.templatePhotoSlot?.sampleAssetId;
        if (sampleId) element.photoId = sampleId;
      }
      applyTemplateText(element, values);
    }
  }
  const info: TemplateDocumentInfo = {
    id: template.template?.id ?? "template",
    name: template.template?.name ?? input.title,
    ...(input.templateVersion ? { version: input.templateVersion } : {}),
  };
  next.template = info;
  return documentSchema.parse(next);
}

const ETHIOPIC_FONTS = ["Noto Sans Ethiopic", "Noto Serif Ethiopic", "Abyssinica SIL"];

/** Publish checks that are specific to template documents. */
export function validateTemplateDocument(document: PhotoBookDocument): TemplateValidationIssue[] {
  const issues: TemplateValidationIssue[] = [];
  const spreads = [document.cover, ...document.spreads];
  const hasEthiopicFont =
    ETHIOPIC_FONTS.includes(document.theme.fontPairing.ethiopic ?? "") ||
    ETHIOPIC_FONTS.includes(document.theme.fontPairing.display) ||
    ETHIOPIC_FONTS.includes(document.theme.fontPairing.body);
  if (!hasEthiopicFont) {
    issues.push({
      code: "no-ethiopic-font",
      severity: "critical",
      message: "The theme has no Amharic-capable font.",
      remedy: "Choose Noto Sans Ethiopic, Noto Serif Ethiopic or Abyssinica SIL in the theme.",
    });
  }
  for (const issue of preflight(document)) {
    if (["empty-photo-frame", "empty-page"].includes(issue.code)) continue;
    issues.push({
      code: issue.code,
      severity: issue.severity,
      message: issue.message,
      remedy: issue.remedy,
      ...(issue.elementId ? { elementId: issue.elementId } : {}),
      ...(issue.spreadId ? { spreadId: issue.spreadId } : {}),
    });
  }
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
        } else {
          const slot = element.templatePhotoSlot;
          if (!slot) {
            issues.push({
              code: "photo-slot-options-missing",
              severity: "critical",
              message: "A photo slot has no orientation, role or priority settings.",
              remedy: "Open slot settings and save the photo slot options.",
              spreadId: spread.id,
              elementId: element.id,
            });
          } else {
            if (slot.priority < 0 || slot.priority > 99) {
              issues.push({
                code: "photo-slot-priority",
                severity: "critical",
                message: "Photo slot priority must be between 0 and 99.",
                remedy: "Choose a priority from 0 to 99.",
                spreadId: spread.id,
                elementId: element.id,
              });
            }
            if (
              !slot.mayBeEmpty &&
              !element.photoId &&
              !slot.samplePhotoId &&
              !slot.sampleAssetId
            ) {
              issues.push({
                code: "empty-required-slot",
                severity: "warning",
                message: "A required photo slot has no sample photo.",
                remedy: "Attach a licensed sample or allow the slot to be empty.",
                spreadId: spread.id,
                elementId: element.id,
              });
            }
            if (slot.samplePhotoId && !document.assets[slot.samplePhotoId]) {
              issues.push({
                code: "missing-sample-photo",
                severity: "warning",
                message: "The sample photo for this slot is missing from the document assets.",
                remedy: "Relink the sample photo or remove it.",
                spreadId: spread.id,
                elementId: element.id,
              });
            }
          }
          if (element.photoId) {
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
        } else {
          const slot = element.templateTextSlot;
          if (!slot) {
            issues.push({
              code: "text-slot-options-missing",
              severity: "warning",
              message: "A text slot has no prompt, character limit or field type.",
              remedy: "Open slot settings and save the text slot options.",
              spreadId: spread.id,
              elementId: element.id,
            });
          } else {
            if (slot.maxChars < 1 || slot.maxChars > 2000) {
              issues.push({
                code: "text-slot-max-chars",
                severity: "critical",
                message: "Text slot character limits must be between 1 and 2,000.",
                remedy: "Set a character limit the customer can reasonably fill.",
                spreadId: spread.id,
                elementId: element.id,
              });
            }
            if (
              element.content.length > slot.maxChars &&
              !/\{\{?\s*\w+\s*\}?\}/.test(element.content)
            ) {
              issues.push({
                code: "text-slot-over-limit",
                severity: "warning",
                message: "A text slot's sample copy exceeds its character limit.",
                remedy: "Shorten the sample copy or increase the character limit.",
                spreadId: spread.id,
                elementId: element.id,
              });
            }
          }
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

  for (const spread of spreads) {
    if (spread.repeatable && spread.maxRepeats < spread.minRepeats) {
      issues.push({
        code: "spread-repeat-range",
        severity: "critical",
        message: "A repeatable spread has a maximum below its minimum.",
        remedy: "Set max repeats greater than or equal to min repeats.",
        spreadId: spread.id,
      });
    }
    if (spread.minRepeats < 0 || spread.maxRepeats > 20) {
      issues.push({
        code: "spread-repeat-bounds",
        severity: "critical",
        message: "Repeatable spreads must stay between 0 and 20 repeats.",
        remedy: "Bring the minimum and maximum repeats into range.",
        spreadId: spread.id,
      });
    }
    if (spread.kind === "cover" && spread.templateType !== "cover") {
      issues.push({
        code: "cover-page-type",
        severity: "warning",
        message: "The cover spread is not marked as a cover page type.",
        remedy: "Set the cover spread page type to cover.",
        spreadId: spread.id,
      });
    }
    if (spread.kind !== "cover" && spread.templateType === "cover") {
      issues.push({
        code: "interior-cover-type",
        severity: "warning",
        message: "An interior spread is marked as a cover.",
        remedy: "Choose an interior page type.",
        spreadId: spread.id,
      });
    }
    for (const element of spread.elements) {
      if (element.type !== "photo-frame" || element.templateSlot !== "photo") continue;
      const sampleId = element.templatePhotoSlot?.samplePhotoId;
      if (sampleId && !document.assets[sampleId]?.templateAssetId) {
        issues.push({
          code: "unlicensed-sample",
          severity: "critical",
          message: "A sample photo has no linked licence record.",
          remedy:
            "Register the sample in the asset library and link its licence before publishing.",
          spreadId: spread.id,
          elementId: element.id,
        });
      }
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
