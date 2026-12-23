import {
  getBinding,
  getProductRules,
  validateProductConfig,
  type ProductConfig,
  type ProductRules,
} from "@photobook/projects";

import { adaptDocument, type AdaptationReport, type AdaptationTier } from "./adaptation";
import {
  documentSchema,
  type DocumentElement,
  type Page,
  type PhotoBookDocument,
  type PhotoFrameElement,
  type Product,
  type ShapeElement,
  type Spread,
  type StickerElement,
  type TextElement,
  type TextStyle,
  type QrCodeElement,
} from "./types";
import { productFromConfig } from "./units";
import {
  documentPageKeys,
  elementOriginId,
  ensureTemplateOriginIds,
  hasTemplateOriginIds,
} from "./template-variants";

export type SizeChangeMode = "template-variant" | "geometric";

export class SizeChangeError extends Error {
  readonly code: string;
  readonly issues: string[];

  constructor(code: string, message: string, issues: string[] = []) {
    super(message);
    this.name = "SizeChangeError";
    this.code = code;
    this.issues = issues;
  }
}

export interface ChangeDocumentSizeInput {
  projectDocument: PhotoBookDocument;
  targetConfig: ProductConfig;
  rules?: ProductRules;
  /** Template variant the project's current document was created from. */
  sourceVariantDocument?: PhotoBookDocument | null | undefined;
  /** Approved variant of the same published template version at the target size. */
  targetVariantDocument?: PhotoBookDocument | null | undefined;
  /** Optional per-page review flags from the target variant metadata. */
  targetVariantFlaggedPageKeys?: string[];
  now?: string;
}

export interface ChangeDocumentSizeResult {
  document: PhotoBookDocument;
  report: AdaptationReport;
  tier: AdaptationTier | null;
  mode: SizeChangeMode;
  mappedTemplateElements: number;
  mappedCustomerElements: number;
  flaggedPages: number;
  issues: string[];
}

function sameJson(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function assertTargetConfig(
  current: PhotoBookDocument,
  targetConfig: ProductConfig,
  rules: ProductRules,
): void {
  const issues = validateProductConfig(targetConfig, rules);
  if (issues.length > 0) {
    throw new SizeChangeError(
      "invalid-size-target",
      issues.map((issue) => issue.message).join(" "),
      issues.map((issue) => issue.message),
    );
  }
  if (targetConfig.binding !== current.product.binding) {
    throw new SizeChangeError(
      "binding-change-not-allowed",
      "Changing size cannot change the binding.",
    );
  }
  if (targetConfig.cover !== current.product.coverType) {
    throw new SizeChangeError(
      "cover-change-not-allowed",
      "Changing size cannot change the cover type.",
    );
  }
  if (targetConfig.pageCount !== current.product.pageCount) {
    throw new SizeChangeError(
      "page-count-change-not-allowed",
      "Changing size cannot change the page count.",
    );
  }
  const sourceModel = getBinding(current.product.binding, rules).pageModel;
  const targetModel = getBinding(targetConfig.binding, rules).pageModel;
  if (sourceModel !== targetModel) {
    throw new SizeChangeError(
      "page-model-change-not-allowed",
      "That size target would need re-pagination, so it cannot be selected.",
    );
  }
}

function mergeBaseOverrides(
  next: DocumentElement,
  current: DocumentElement,
  source: DocumentElement | null,
): DocumentElement {
  const sourceRecord = source as unknown as Record<string, unknown> | null;
  const currentRecord = current as unknown as Record<string, unknown>;
  const nextRecord = next as unknown as Record<string, unknown>;
  for (const key of ["rotation", "opacity", "accentSlot", "resizeConstraints", "locked"] as const) {
    if (
      sourceRecord &&
      !sameJson(currentRecord[key], sourceRecord[key]) &&
      currentRecord[key] !== undefined
    ) {
      nextRecord[key] = structuredClone(currentRecord[key]);
    }
  }
  return next;
}

function mergeTextStyle(
  current: TextStyle,
  source: TextStyle | null,
  target: TextStyle,
): TextStyle {
  const next = structuredClone(target);
  if (!source) return next;
  const keys = Object.keys(target) as Array<keyof TextStyle>;
  for (const key of keys) {
    if (key === "fontSizePt") {
      if (current.fontSizePt !== source.fontSizePt && source.fontSizePt > 0) {
        const ratio = target.fontSizePt / source.fontSizePt;
        next.fontSizePt = Math.max(
          4,
          Math.min(240, Math.round(current.fontSizePt * ratio * 100) / 100),
        );
      }
      continue;
    }
    if (!sameJson(current[key], source[key])) {
      const value = current[key];
      if (value !== undefined) {
        (next as Record<string, unknown>)[key] = structuredClone(value);
      }
    }
  }
  return next;
}

function mergeMatchedElement(
  current: DocumentElement,
  target: DocumentElement,
  source: DocumentElement | null,
): DocumentElement {
  if (current.type !== target.type) return structuredClone(current);
  const next = structuredClone(target);
  next.id = current.id;
  next.templateElementId = current.templateElementId ?? target.templateElementId;
  next.slotId = current.slotId ?? target.slotId ?? next.templateElementId;
  const merged = mergeBaseOverrides(next, current, source);

  if (merged.type === "photo-frame" && current.type === "photo-frame") {
    merged.photoId = current.photoId;
    merged.crop = structuredClone(current.crop);
    merged.adjustments = structuredClone(current.adjustments);
    if (source?.type === "photo-frame") {
      if (!sameJson(current.border, source.border)) {
        merged.border = structuredClone(current.border);
      }
      if (!sameJson(current.shadow, source.shadow)) {
        merged.shadow = current.shadow;
      }
    }
    return merged;
  }
  if (merged.type === "text" && current.type === "text") {
    merged.content = current.content;
    merged.style = mergeTextStyle(
      current.style,
      source?.type === "text" ? source.style : null,
      target.type === "text" ? target.style : current.style,
    );
    return merged;
  }
  if (merged.type === "shape" && current.type === "shape" && target.type === "shape") {
    const sourceShape = source?.type === "shape" ? source : null;
    const nextShape = merged as ShapeElement;
    const currentShape = current as ShapeElement;
    const targetShape = target as ShapeElement;
    const sourceStyle = sourceShape as ShapeElement | null;
    const keys: Array<
      keyof Pick<ShapeElement, "shape" | "fill" | "stroke" | "strokeWidthMm" | "radiusMm">
    > = ["shape", "fill", "stroke", "strokeWidthMm", "radiusMm"];
    for (const key of keys) {
      if (sourceStyle && !sameJson(currentShape[key], sourceStyle[key])) {
        nextShape[key] = currentShape[key] as never;
      } else {
        nextShape[key] = targetShape[key] as never;
      }
    }
    return merged;
  }
  if (merged.type === "sticker" && current.type === "sticker" && target.type === "sticker") {
    const currentSticker = current as StickerElement;
    const targetSticker = target as StickerElement;
    const sourceSticker = source?.type === "sticker" ? source : null;
    if (sourceSticker && currentSticker.assetId !== sourceSticker.assetId) {
      (merged as StickerElement).assetId = currentSticker.assetId;
    } else {
      (merged as StickerElement).assetId = targetSticker.assetId;
    }
    if (sourceSticker && !sameJson(currentSticker.tint, sourceSticker.tint)) {
      (merged as StickerElement).tint = currentSticker.tint;
    }
    return merged;
  }
  if (merged.type === "qr-code" && current.type === "qr-code" && target.type === "qr-code") {
    const currentQr = current as QrCodeElement;
    const targetQr = target as QrCodeElement;
    const sourceQr = source?.type === "qr-code" ? source : null;
    for (const key of ["url", "foreground", "background"] as const) {
      if (sourceQr && currentQr[key] !== sourceQr[key]) {
        (merged as QrCodeElement)[key] = currentQr[key];
      } else {
        (merged as QrCodeElement)[key] = targetQr[key];
      }
    }
    return merged;
  }
  return merged;
}

function originMap(elements: DocumentElement[]): Map<string, DocumentElement> {
  const map = new Map<string, DocumentElement>();
  for (const element of elements) {
    const origin = elementOriginId(element);
    if (origin && !map.has(origin)) map.set(origin, element);
  }
  return map;
}

function allElements(document: PhotoBookDocument): DocumentElement[] {
  return [document.cover, ...document.spreads].flatMap((spread) => spread.elements);
}

function findTargetSpread(
  targetDocument: PhotoBookDocument,
  currentSpread: Spread,
  currentKeys: Map<string, string>,
  targetKeys: Map<string, string>,
): Spread | null {
  const keys = new Set(
    currentSpread.pages
      .map((page) => currentKeys.get(page.id) ?? page.sourcePageKey)
      .filter((key): key is string => Boolean(key)),
  );
  if (targetDocument.cover.kind === "cover" && currentSpread.kind === "cover") {
    const matches = targetDocument.cover.pages.filter((page) =>
      keys.has(targetKeys.get(page.id) ?? page.sourcePageKey ?? page.id),
    );
    return matches.length > 0 ? targetDocument.cover : null;
  }
  let best: Spread | null = null;
  let bestOverlap = 0;
  for (const candidate of targetDocument.spreads) {
    const overlap = candidate.pages.filter((page) =>
      keys.has(targetKeys.get(page.id) ?? page.sourcePageKey ?? page.id),
    ).length;
    if (overlap > bestOverlap) {
      best = candidate;
      bestOverlap = overlap;
    }
  }
  return bestOverlap > 0 ? best : null;
}

function mapPage(
  currentPage: Page,
  targetSpread: Spread,
  key: string | undefined,
  targetKeys: Map<string, string>,
): Page {
  const targetPage =
    targetSpread.pages.find(
      (page) => (targetKeys.get(page.id) ?? page.sourcePageKey ?? page.id) === key,
    ) ?? null;
  return {
    ...structuredClone(currentPage),
    ...(key
      ? { sourcePageKey: key }
      : targetPage?.sourcePageKey
        ? { sourcePageKey: targetPage.sourcePageKey }
        : {}),
    endPaper: targetPage?.endPaper ?? currentPage.endPaper,
  };
}

function mapTemplateSpread(
  currentSpread: Spread,
  targetSpread: Spread,
  sourceSpread: Spread | null,
  geometricDocument: PhotoBookDocument,
  currentKeys: Map<string, string>,
  targetKeys: Map<string, string>,
): { spread: Spread; mappedTemplate: number; mappedCustomer: number } {
  const targetByOrigin = originMap(targetSpread.elements);
  const sourceByOrigin = originMap(sourceSpread?.elements ?? []);
  const geometricElements = new Map(
    allElements(geometricDocument).map((element) => [element.id, element]),
  );
  let mappedTemplate = 0;
  let mappedCustomer = 0;
  const seenOrigins = new Set<string>();
  const elements = currentSpread.elements.map((currentElement) => {
    const origin = elementOriginId(currentElement);
    const targetElement =
      origin && !seenOrigins.has(origin) ? targetByOrigin.get(origin) : undefined;
    if (targetElement && targetElement.type === currentElement.type) {
      if (origin) seenOrigins.add(origin);
      const sourceElement = origin ? (sourceByOrigin.get(origin) ?? null) : null;
      mappedTemplate += 1;
      return mergeMatchedElement(currentElement, targetElement, sourceElement);
    }
    mappedCustomer += 1;
    return structuredClone(geometricElements.get(currentElement.id) ?? currentElement);
  });

  const pages = currentSpread.pages.map((page) =>
    mapPage(page, targetSpread, currentKeys.get(page.id) ?? page.sourcePageKey, targetKeys),
  );
  const mapped: Spread = {
    ...structuredClone(currentSpread),
    background: structuredClone(targetSpread.background),
    ...(targetSpread.coverBackgrounds
      ? { coverBackgrounds: structuredClone(targetSpread.coverBackgrounds) }
      : { coverBackgrounds: undefined }),
    layoutId: targetSpread.layoutId,
    templateType: targetSpread.templateType,
    repeatable: targetSpread.repeatable,
    minRepeats: targetSpread.minRepeats,
    maxRepeats: targetSpread.maxRepeats,
    optional: targetSpread.optional,
    spineWidthMm: targetSpread.spineWidthMm,
    pages,
    elements,
  };
  if (mapped.coverBackgrounds === undefined) delete mapped.coverBackgrounds;
  return { spread: mapped, mappedTemplate, mappedCustomer };
}

/**
 * Change a customer book to another size while preserving binding, cover,
 * pagination and content inventory. Template-derived books map photo/text slots,
 * crops, text overrides and decorations from the target variant of the same
 * template version; customer-added elements and legacy books use pure
 * deterministic geometric adaptation.
 */
export function changeDocumentSize(input: ChangeDocumentSizeInput): ChangeDocumentSizeResult {
  const rules = input.rules ?? getProductRules();
  const current = documentSchema.parse(structuredClone(input.projectDocument));
  const targetConfig = { ...input.targetConfig };
  assertTargetConfig(current, targetConfig, rules);
  const target: Product = productFromConfig(targetConfig, current.product.paper, rules);
  const geometricResult = adaptDocument(current, target, { rules });
  const geometricDocument = geometricResult.document;
  if (geometricResult.report.status === "rejected") {
    return {
      document: current,
      report: geometricResult.report,
      tier: null,
      mode: "geometric",
      mappedTemplateElements: 0,
      mappedCustomerElements: 0,
      flaggedPages: 0,
      issues: geometricResult.report.issues.map((issue) => issue.message),
    };
  }

  const hasTemplateMapping =
    Boolean(current.template) &&
    hasTemplateOriginIds(current) &&
    Boolean(input.sourceVariantDocument) &&
    Boolean(input.targetVariantDocument) &&
    input.targetVariantDocument?.product.size === targetConfig.size &&
    input.targetVariantDocument?.product.pageCount === current.product.pageCount &&
    input.targetVariantDocument?.product.binding === current.product.binding &&
    input.targetVariantDocument?.product.coverType === current.product.coverType;

  if (!hasTemplateMapping || !input.targetVariantDocument) {
    return {
      document: {
        ...geometricDocument,
        ...(input.now ? { updatedAt: input.now } : {}),
      },
      report: geometricResult.report,
      tier: geometricResult.report.tier,
      mode: "geometric",
      mappedTemplateElements: 0,
      mappedCustomerElements: allElements(current).length,
      flaggedPages: 0,
      issues: geometricResult.report.issues.map((issue) => issue.message),
    };
  }

  const sourceDocument = ensureTemplateOriginIds(input.sourceVariantDocument!);
  const targetDocument = ensureTemplateOriginIds(input.targetVariantDocument);
  const currentKeys = documentPageKeys(current);
  const sourceKeys = documentPageKeys(sourceDocument);
  const targetKeys = documentPageKeys(targetDocument);
  const sourceSpreadByKey = new Map<string, Spread>();
  for (const spread of [sourceDocument.cover, ...sourceDocument.spreads]) {
    for (const page of spread.pages) {
      const key = sourceKeys.get(page.id) ?? page.sourcePageKey ?? page.id;
      sourceSpreadByKey.set(key, spread);
    }
  }
  const geometricSpreadById = new Map(
    [geometricDocument.cover, ...geometricDocument.spreads].map((spread) => [spread.id, spread]),
  );

  let mappedTemplateElements = 0;
  let mappedCustomerElements = 0;

  const mapSpread = (currentSpread: Spread, isCover: boolean): Spread => {
    const targetSpread = isCover
      ? findTargetSpread(targetDocument, currentSpread, currentKeys, targetKeys)
      : findTargetSpread(targetDocument, currentSpread, currentKeys, targetKeys);
    if (!targetSpread || targetSpread.pages.length !== currentSpread.pages.length) {
      mappedCustomerElements += currentSpread.elements.length;
      return structuredClone(geometricSpreadById.get(currentSpread.id) ?? currentSpread);
    }
    if (isCover && targetSpread.kind !== "cover") {
      mappedCustomerElements += currentSpread.elements.length;
      return structuredClone(geometricSpreadById.get(currentSpread.id) ?? currentSpread);
    }
    const firstKey =
      currentKeys.get(currentSpread.pages[0]?.id ?? "") ?? currentSpread.pages[0]?.sourcePageKey;
    const sourceSpread = firstKey ? (sourceSpreadByKey.get(firstKey) ?? null) : null;
    const result = mapTemplateSpread(
      currentSpread,
      targetSpread,
      sourceSpread,
      geometricDocument,
      currentKeys,
      targetKeys,
    );
    mappedTemplateElements += result.mappedTemplate;
    mappedCustomerElements += result.mappedCustomer;
    return result.spread;
  };

  const document: PhotoBookDocument = {
    ...current,
    product: {
      ...geometricDocument.product,
      // Keep the target product snapshot from the adaptation engine.
    },
    cover: mapSpread(current.cover, true),
    spreads: current.spreads.map((spread) => mapSpread(spread, false)),
    ...(input.now ? { updatedAt: input.now } : {}),
  };
  // Pages and elements keep customer ids; variant metadata may refer to fresh
  // page keys. Store the mapped document and a summary on the result.
  const flaggedPages = input.targetVariantFlaggedPageKeys?.length ?? 0;
  const tier =
    geometricResult.report.tier ??
    (targetDocument.product.size === current.product.size ? "uniform" : "constraint");
  return {
    document: documentSchema.parse(document),
    report: geometricResult.report,
    tier,
    mode: "template-variant",
    mappedTemplateElements,
    mappedCustomerElements,
    flaggedPages,
    issues: geometricResult.report.issues.map((issue) => issue.message),
  };
}

/** Phase 8 order/lock hooks can tighten this guard without changing mapping. */
export function canChangeSize(document: PhotoBookDocument): boolean {
  return document.spreads.length > 0 && document.product.pageCount >= 4;
}

export type { PhotoFrameElement, TextElement };
