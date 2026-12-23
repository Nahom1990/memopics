import { z } from "zod";

import type { AdaptationReport } from "./adaptation";
import { adaptDocumentToConfig } from "./adaptation";
import { validateTemplateDocument, type TemplateValidationIssue } from "./template";
import { migrateDocument } from "./migrations";
import {
  documentSchema,
  type DocumentElement,
  type Page,
  type PhotoBookDocument,
  type Spread,
} from "./types";
import { getProductRules, type ProductConfig, type ProductRules } from "@photobook/projects";

export const TEMPLATE_VARIANT_STATUSES = ["auto", "reviewed", "custom", "unavailable"] as const;
export const templateVariantStatusSchema = z.enum(TEMPLATE_VARIANT_STATUSES);
export type TemplateVariantStatus = z.infer<typeof templateVariantStatusSchema>;

export const adaptationTierSchema = z.enum(["uniform", "constraint", "relayout"]);

const adaptationIssueSchema = z.object({
  code: z.string(),
  severity: z.enum(["info", "warning", "error"]),
  path: z.string(),
  message: z.string(),
  elementId: z.string().optional(),
  spreadId: z.string().optional(),
});

const adaptationEndpointSchema = z.object({
  key: z.string(),
  label: z.string(),
  binding: z.string(),
  cover: z.string(),
  pageCount: z.number().int(),
  trimWidthMm: z.number(),
  trimHeightMm: z.number(),
  safeMm: z.number(),
  gutterMm: z.number(),
  spineWidthMm: z.number(),
});

const adaptationMetricsSchema = z.object({
  aspectDelta: z.number(),
  scaleX: z.number(),
  scaleY: z.number(),
  uniformScale: z.number().nullable(),
  typographyScale: z.number(),
  safeMarginMm: z.number(),
  marginDeltaMm: z.number(),
  spineDeltaMm: z.number(),
  spreadWideFrames: z.number().int(),
  faceCount: z.number().int(),
  faceSafeCount: z.number().int(),
  cropsAdjusted: z.number().int(),
  constraintViolations: z.number().int(),
});

const elementAdaptationReportSchema = z.object({
  elementId: z.string(),
  spreadId: z.string(),
  type: z.enum(["photo-frame", "text", "shape", "sticker", "qr-code"]),
  action: z.enum(["scaled", "constrained", "relaid-out", "unchanged"]),
  before: z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() }),
  after: z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() }),
  scaleX: z.number(),
  scaleY: z.number(),
  fontSizeScale: z.number(),
  constraintsSatisfied: z.boolean(),
  cropAdjusted: z.boolean(),
  faceSafe: z.boolean().nullable(),
  issues: z.array(adaptationIssueSchema),
});

export const adaptationReportSchema = z.object({
  version: z.literal(1),
  status: z.enum(["adapted", "rejected"]),
  tier: adaptationTierSchema.nullable(),
  deterministic: z.literal(true),
  source: adaptationEndpointSchema,
  target: adaptationEndpointSchema,
  selectedLayoutIds: z.array(z.string()),
  metrics: adaptationMetricsSchema,
  quality: z.object({
    score: z.number(),
    label: z.enum(["excellent", "good", "fair", "poor"]),
    errors: z.number().int(),
    warnings: z.number().int(),
    info: z.number().int(),
  }),
  issues: z.array(adaptationIssueSchema),
  elements: z.array(elementAdaptationReportSchema),
});

export const templateVariantPageMetaSchema = z.object({
  sourcePageKey: z.string().min(1).max(120),
  adaptation: z.enum(["auto", "locked"]).default("auto"),
  tier: adaptationTierSchema.nullable().default(null),
  report: adaptationReportSchema.nullable().default(null),
  /** Fingerprint of the base template page this variant was adapted from. */
  baseFingerprint: z.string().min(1).max(120).default("legacy"),
  baseChanged: z.boolean().default(false),
  needsReview: z.boolean().default(false),
  issueCount: z.number().int().min(0).default(0),
});
export type TemplateVariantPageMeta = z.infer<typeof templateVariantPageMetaSchema>;

export const templateSizeVariantSchema = z.object({
  sizeKey: z.string().min(1).max(64),
  status: templateVariantStatusSchema,
  document: documentSchema,
  pages: z.record(z.string(), templateVariantPageMetaSchema).default({}),
  generatedAt: z.string().nullable().default(null),
  updatedAt: z.string().nullable().default(null),
});
export type TemplateSizeVariant = z.infer<typeof templateSizeVariantSchema>;

export const templateVariantsSchema = z.record(z.string(), templateSizeVariantSchema);
export type TemplateVariants = z.infer<typeof templateVariantsSchema>;

/**
 * Validate persisted template variants after migrating any legacy document
 * schema versions. Returns an empty map when the stored value is malformed,
 * matching the tolerant behaviour used by catalog and project creation.
 */
export function migrateTemplateVariants(value: unknown): TemplateVariants {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const variants: TemplateVariants = {};
  for (const [sizeKey, entry] of Object.entries(value)) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return {};
    const variant = entry as Record<string, unknown>;
    let document: PhotoBookDocument;
    try {
      document = migrateDocument(variant.document);
    } catch {
      return {};
    }
    const parsed = templateSizeVariantSchema.safeParse({ ...variant, document });
    if (!parsed.success) return {};
    variants[sizeKey] = parsed.data;
  }
  return variants;
}

export interface TemplateVariantMatrixRow {
  sizeKey: string;
  status: TemplateVariantStatus | "missing";
  hasVariant: boolean;
  needsReviewCount: number;
  lockedCount: number;
  baseChangedCount: number;
  issueCount: number;
  pageCount: number;
  outOfDatePageKeys: string[];
  variantCriticalIssues: number;
  variantWarningIssues: number;
  offered: boolean;
}

export interface TemplateVariantMatrixEntry {
  sizeKey: string;
  label: string;
  enabled: boolean;
  bindingAllowed: boolean;
  printable: boolean;
  inHouse: boolean;
  readyToGenerate: boolean;
  needsSetup: string[];
  row: TemplateVariantMatrixRow;
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((entry) => canonical(entry)).join(",")}]`;
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

/** Small deterministic hash (FNV-1a) used for base-change detection. */
export function stableHash(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/**
 * Stamp stable origin ids on a template or customer document. Existing ids are
 * never rewritten, so repeated migration is idempotent.
 */
export function ensureTemplateOriginIds(document: PhotoBookDocument): PhotoBookDocument {
  const next = structuredClone(document);
  for (const spread of [next.cover, ...next.spreads]) {
    for (const page of spread.pages) {
      page.sourcePageKey = page.sourcePageKey ?? page.id;
    }
    for (const element of spread.elements) {
      const origin = element.templateElementId ?? element.slotId ?? element.id;
      element.templateElementId = element.templateElementId ?? origin;
      element.slotId = element.slotId ?? origin;
    }
  }
  return documentSchema.parse(next);
}

export function hasTemplateOriginIds(document: PhotoBookDocument): boolean {
  const spreads = [document.cover, ...document.spreads];
  return spreads.some(
    (spread) =>
      spread.elements.some((element) => Boolean(element.templateElementId ?? element.slotId)) ||
      spread.pages.some((page) => Boolean(page.sourcePageKey)),
  );
}

export function elementOriginId(element: DocumentElement): string | null {
  return element.templateElementId ?? element.slotId ?? null;
}

/**
 * Stable page keys within one document. The key is the base page key when
 * present; legacy pages fall back to their own page id.
 */
export function documentPageKeys(document: PhotoBookDocument): Map<string, string> {
  const result = new Map<string, string>();
  const used = new Set<string>();
  for (const spread of [document.cover, ...document.spreads]) {
    for (const page of spread.pages) {
      const base = page.sourcePageKey ?? page.id;
      let key = base;
      let suffix = 2;
      while (used.has(key)) {
        key = `${base}#${suffix}`;
        suffix += 1;
      }
      used.add(key);
      result.set(page.id, key);
    }
  }
  return result;
}

/** Fingerprint the authored content of a spread/page for base-change detection. */
export function templatePageFingerprint(spread: Spread, page: Page, rules?: ProductRules): string {
  void rules;
  const pageKey = page.sourcePageKey ?? page.id;
  const elements = spread.elements.map((element) => {
    const copy = { ...element } as Record<string, unknown>;
    delete copy.id;
    delete copy.templateElementId;
    delete copy.slotId;
    return copy;
  });
  const content = {
    pageKey,
    page: {
      label: page.label ?? null,
      endPaper: page.endPaper,
      locked: page.locked,
    },
    spread: {
      kind: spread.kind,
      background: spread.background,
      coverBackgrounds: spread.coverBackgrounds ?? null,
      locked: spread.locked,
      spineWidthMm: spread.spineWidthMm ?? null,
      layoutId: spread.layoutId ?? null,
      templateType: spread.templateType,
      repeatable: spread.repeatable,
      minRepeats: spread.minRepeats,
      maxRepeats: spread.maxRepeats,
      optional: spread.optional,
    },
    elements,
  };
  return `${pageKey.slice(0, 48)}-${stableHash(canonical(content))}`;
}

export interface TemplatePageEntry {
  pageKey: string;
  spread: Spread;
  page: Page;
  pageIndex: number;
  spreadIndex: number;
  isCover: boolean;
  fingerprint: string;
}

export function templatePageEntries(
  document: PhotoBookDocument,
  rules?: ProductRules,
): Map<string, TemplatePageEntry> {
  const result = new Map<string, TemplatePageEntry>();
  [document.cover, ...document.spreads].forEach((spread, spreadIndex) => {
    const keys = documentPageKeys(document);
    spread.pages.forEach((page, pageIndex) => {
      const pageKey = keys.get(page.id) ?? page.sourcePageKey ?? page.id;
      result.set(pageKey, {
        pageKey,
        spread,
        page,
        pageIndex,
        spreadIndex,
        isCover: spread.kind === "cover",
        fingerprint: templatePageFingerprint(spread, page, rules),
      });
    });
  });
  return result;
}

export function basePageFingerprints(
  document: PhotoBookDocument,
  rules?: ProductRules,
): Map<string, string> {
  return new Map(
    [...templatePageEntries(document, rules).entries()].map(([key, entry]) => [
      key,
      entry.fingerprint,
    ]),
  );
}

function targetProductConfig(document: PhotoBookDocument, sizeKey: string): ProductConfig {
  return {
    size: sizeKey,
    binding: document.product.binding,
    cover: document.product.coverType,
    pageCount: document.product.pageCount,
  };
}

function pageIssuesForSpread(report: AdaptationReport, spread: Spread): number {
  const ids = new Set([spread.id, ...spread.elements.map((element) => element.id)]);
  return report.issues.filter(
    (issue) =>
      (issue.spreadId !== undefined && issue.spreadId === spread.id) ||
      (issue.elementId !== undefined && ids.has(issue.elementId)),
  ).length;
}

export function createTemplateSizeVariant(
  baseDocumentInput: PhotoBookDocument,
  sizeKey: string,
  options: { rules?: ProductRules; now?: string } = {},
): TemplateSizeVariant {
  const rules = options.rules ?? getProductRules();
  const now = options.now ?? new Date().toISOString();
  const baseDocument = ensureTemplateOriginIds(baseDocumentInput);
  const config = targetProductConfig(baseDocument, sizeKey);
  const result = adaptDocumentToConfig(baseDocument, config, { rules });
  const document = ensureTemplateOriginIds(result.document);
  const baseEntries = templatePageEntries(baseDocument, rules);
  const variantEntries = templatePageEntries(document, rules);
  const targetProduct = document.product;
  const pages: Record<string, TemplateVariantPageMeta> = {};
  for (const [pageKey, entry] of variantEntries) {
    const baseEntry = baseEntries.get(pageKey);
    const reportSlice = result.report;
    const issueCount = pageIssuesForSpread(reportSlice, entry.spread);
    const rejected = result.report.status === "rejected";
    pages[pageKey] = {
      sourcePageKey: pageKey,
      adaptation: "auto",
      tier: result.report.tier,
      report: reportSlice,
      baseFingerprint: baseEntry?.fingerprint ?? "missing-base-page",
      baseChanged: !baseEntry,
      needsReview:
        rejected ||
        result.report.tier === "relayout" ||
        result.report.issues.some(
          (issue) =>
            issue.severity !== "info" && (!issue.spreadId || issue.spreadId === entry.spread.id),
        ) ||
        !baseEntry,
      issueCount,
    };
  }
  return templateSizeVariantSchema.parse({
    sizeKey,
    status: result.report.status === "rejected" ? "unavailable" : "auto",
    document: { ...document, product: { ...targetProduct } },
    pages,
    generatedAt: now,
    updatedAt: now,
  });
}

/** Locate the spread in `document` containing the requested page key. */
export function spreadForPageKey(
  document: PhotoBookDocument,
  pageKey: string,
): { spread: Spread; index: number; isCover: boolean } | null {
  const keys = documentPageKeys(document);
  if (document.cover.pages.some((page) => keys.get(page.id) === pageKey)) {
    return { spread: document.cover, index: 0, isCover: true };
  }
  const index = document.spreads.findIndex((spread) =>
    spread.pages.some((page) => keys.get(page.id) === pageKey),
  );
  if (index < 0) return null;
  return { spread: document.spreads[index]!, index, isCover: false };
}

export function regenerateTemplateSizeVariant(
  baseDocumentInput: PhotoBookDocument,
  existing: TemplateSizeVariant | null | undefined,
  sizeKey: string,
  options: { rules?: ProductRules; now?: string } = {},
): TemplateSizeVariant {
  if (!existing) return createTemplateSizeVariant(baseDocumentInput, sizeKey, options);
  const rules = options.rules ?? getProductRules();
  const now = options.now ?? new Date().toISOString();
  const baseDocument = ensureTemplateOriginIds(baseDocumentInput);
  const fresh = createTemplateSizeVariant(baseDocument, sizeKey, { ...options, rules, now });
  if (fresh.status === "unavailable") return fresh;
  const lockedKeys = Object.entries(existing.pages)
    .filter(([, meta]) => meta.adaptation === "locked")
    .map(([key]) => key);
  const baseEntries = templatePageEntries(baseDocument, rules);
  const document = ensureTemplateOriginIds(fresh.document);
  const keys = documentPageKeys(document);
  const replaced = new Set<string>();
  const pages = { ...fresh.pages };

  for (const pageKey of lockedKeys) {
    if (replaced.has(pageKey)) continue;
    const existingLocation = spreadForPageKey(existing.document, pageKey);
    const freshLocation = spreadForPageKey(document, pageKey);
    if (!existingLocation || !freshLocation) continue;
    const existingSpread = structuredClone(existingLocation.spread);
    // Keep the fresh spread id so any internal references remain unique.
    existingSpread.id = freshLocation.spread.id;
    if (freshLocation.isCover) {
      document.cover = existingSpread;
    } else {
      const freshIndex = document.spreads.findIndex(
        (spread) => spread.id === freshLocation.spread.id,
      );
      if (freshIndex >= 0) document.spreads[freshIndex] = existingSpread;
    }
    const spreadKeys = existingSpread.pages
      .map((page) => keys.get(page.id) ?? page.sourcePageKey ?? page.id)
      .filter((key) => existing.pages[key]?.adaptation === "locked");
    for (const lockedKey of spreadKeys) {
      replaced.add(lockedKey);
      const oldMeta = existing.pages[lockedKey]!;
      const currentBase = baseEntries.get(lockedKey);
      const baseChanged = !currentBase || oldMeta.baseFingerprint !== currentBase.fingerprint;
      pages[lockedKey] = {
        ...oldMeta,
        sourcePageKey: lockedKey,
        adaptation: "locked",
        baseChanged,
        needsReview: oldMeta.needsReview || baseChanged,
      };
    }
  }

  const hasLocked = lockedKeys.length > 0;
  const status: TemplateVariantStatus =
    hasLocked && (existing.status === "custom" || existing.status === "reviewed")
      ? existing.status
      : "auto";
  return templateSizeVariantSchema.parse({
    ...fresh,
    status,
    document,
    pages,
    generatedAt: now,
    updatedAt: now,
  });
}

/** Re-adapt one page/spread from the base template while preserving other edits. */
export function readaptTemplateVariantPage(
  baseDocumentInput: PhotoBookDocument,
  existing: TemplateSizeVariant,
  pageKey: string,
  options: { rules?: ProductRules; now?: string } = {},
): TemplateSizeVariant {
  const rules = options.rules ?? getProductRules();
  const now = options.now ?? new Date().toISOString();
  const fresh = createTemplateSizeVariant(baseDocumentInput, existing.sizeKey, {
    ...options,
    rules,
    now,
  });
  if (fresh.status === "unavailable") return fresh;
  const document = ensureTemplateOriginIds(existing.document);
  const location = spreadForPageKey(fresh.document, pageKey);
  if (!location) return existing;
  const freshSpread = structuredClone(location.spread);
  const currentLocation = spreadForPageKey(document, pageKey);
  if (currentLocation) {
    freshSpread.id = currentLocation.spread.id;
    if (currentLocation.isCover) document.cover = freshSpread;
    else document.spreads[currentLocation.index] = freshSpread;
  } else if (location.isCover) {
    document.cover = freshSpread;
  } else {
    document.spreads.push(freshSpread);
  }
  const keys = documentPageKeys(document);
  const pages = { ...existing.pages };
  for (const page of freshSpread.pages) {
    const key = keys.get(page.id) ?? page.sourcePageKey ?? page.id;
    const meta = fresh.pages[key] ?? Object.values(fresh.pages)[0];
    if (meta) pages[key] = { ...meta, adaptation: "auto" };
  }
  return templateSizeVariantSchema.parse({
    ...existing,
    status: "auto",
    document,
    pages,
    updatedAt: now,
  });
}

export function variantOutOfDatePageKeys(
  baseDocumentInput: PhotoBookDocument,
  variant: TemplateSizeVariant,
  rules?: ProductRules,
): string[] {
  const base = basePageFingerprints(ensureTemplateOriginIds(baseDocumentInput), rules);
  const keys = new Set<string>();
  for (const [pageKey, meta] of Object.entries(variant.pages)) {
    if (meta.baseFingerprint !== (base.get(pageKey) ?? "missing-base-page")) keys.add(pageKey);
  }
  for (const [pageKey, variantMeta] of Object.entries(variant.pages)) {
    if (variantMeta.baseFingerprint === "missing-base-page" && base.has(pageKey)) {
      keys.add(pageKey);
    }
  }
  // Newly added base pages are out of date because the variant cannot contain
  // them until regenerated; removed base pages are caught by the fingerprint
  // check above.
  for (const pageKey of base.keys()) {
    if (!(pageKey in variant.pages)) keys.add(pageKey);
  }
  return [...keys].sort();
}

export function variantNeedsReview(
  baseDocumentInput: PhotoBookDocument,
  variant: TemplateSizeVariant,
  rules?: ProductRules,
): boolean {
  if (Object.values(variant.pages).some((meta) => meta.needsReview || meta.baseChanged)) {
    return true;
  }
  return variantOutOfDatePageKeys(baseDocumentInput, variant, rules).length > 0;
}

export function lockTemplateVariantPage(
  variant: TemplateSizeVariant,
  pageKey: string,
  locked: boolean,
  now = new Date().toISOString(),
): TemplateSizeVariant {
  const meta = variant.pages[pageKey];
  if (!meta) throw new Error(`Unknown variant page ${pageKey}.`);
  return templateSizeVariantSchema.parse({
    ...variant,
    status: variant.status === "auto" && locked ? "custom" : variant.status,
    pages: {
      ...variant.pages,
      [pageKey]: { ...meta, adaptation: locked ? "locked" : "auto" },
    },
    updatedAt: now,
  });
}

export function markTemplateVariantReviewed(
  variant: TemplateSizeVariant,
  baseDocumentInput?: PhotoBookDocument,
  options: { rules?: ProductRules; now?: string } = {},
): TemplateSizeVariant {
  const now = options.now ?? new Date().toISOString();
  const fingerprints = baseDocumentInput
    ? basePageFingerprints(ensureTemplateOriginIds(baseDocumentInput), options.rules)
    : null;
  const pages = Object.fromEntries(
    Object.entries(variant.pages).map(([pageKey, meta]) => [
      pageKey,
      {
        ...meta,
        needsReview: false,
        baseChanged: false,
        ...(fingerprints?.has(pageKey) ? { baseFingerprint: fingerprints.get(pageKey)! } : {}),
      },
    ]),
  );
  return templateSizeVariantSchema.parse({
    ...variant,
    status: variant.status === "unavailable" ? "unavailable" : "reviewed",
    pages,
    updatedAt: now,
  });
}

export function updateTemplateVariantDocument(
  variant: TemplateSizeVariant,
  documentInput: PhotoBookDocument,
  now = new Date().toISOString(),
): TemplateSizeVariant {
  const document = ensureTemplateOriginIds(documentInput);
  return templateSizeVariantSchema.parse({
    ...variant,
    status: variant.status === "unavailable" ? "unavailable" : "custom",
    document,
    updatedAt: now,
  });
}

export function setTemplateVariantStatus(
  variant: TemplateSizeVariant,
  status: TemplateVariantStatus,
  now = new Date().toISOString(),
): TemplateSizeVariant {
  return templateSizeVariantSchema.parse({ ...variant, status, updatedAt: now });
}

export function validateTemplateSizeVariant(
  variant: TemplateSizeVariant,
  templateId: string,
): TemplateValidationIssue[] {
  const issues = validateTemplateDocument(variant.document);
  if (
    variant.document.projectId !== `template:${templateId}` &&
    variant.document.projectId !== templateId
  ) {
    issues.push({
      code: "variant-template-mismatch",
      severity: "critical",
      message: `Variant ${variant.sizeKey} belongs to a different template.`,
      remedy: "Regenerate the variant from this template's base document.",
    });
  }
  if (variant.document.product.size !== variant.sizeKey) {
    issues.push({
      code: "variant-size-mismatch",
      severity: "critical",
      message: `Variant ${variant.sizeKey} contains a ${variant.document.product.size} document.`,
      remedy: "Regenerate the variant at its target size.",
    });
  }
  return issues;
}

export function variantPageIssueCounts(
  variant: TemplateSizeVariant,
  templateId: string,
): { critical: number; warning: number; total: number } {
  const issues = validateTemplateSizeVariant(variant, templateId);
  return {
    critical: issues.filter((issue) => issue.severity === "critical").length,
    warning: issues.filter((issue) => issue.severity === "warning").length,
    total: issues.length,
  };
}

/**
 * Auto-adapted variants are only offered when the admin opted in. Reviewed and
 * custom variants are offered by default; unavailable variants never are.
 */
export function templateVariantIsOffered(
  variant: TemplateSizeVariant,
  offerAutoAdaptedSizes: boolean,
): boolean {
  if (variant.status === "unavailable") return false;
  if (variant.status === "auto") return offerAutoAdaptedSizes;
  return variant.status === "reviewed" || variant.status === "custom";
}

export function buildTemplateVariantMatrixRow(
  baseDocumentInput: PhotoBookDocument,
  templateId: string,
  variant: TemplateSizeVariant | null | undefined,
  options: { offerAutoAdaptedSizes?: boolean; rules?: ProductRules } = {},
): TemplateVariantMatrixRow {
  if (!variant) {
    return {
      sizeKey: "",
      status: "missing",
      hasVariant: false,
      needsReviewCount: 0,
      lockedCount: 0,
      baseChangedCount: 0,
      issueCount: 0,
      pageCount: baseDocumentInput.spreads.reduce((sum, spread) => sum + spread.pages.length, 0),
      outOfDatePageKeys: [],
      variantCriticalIssues: 0,
      variantWarningIssues: 0,
      offered: false,
    };
  }
  const base = ensureTemplateOriginIds(baseDocumentInput);
  const outOfDate = variantOutOfDatePageKeys(base, variant, options.rules);
  const issueCounts = variantPageIssueCounts(variant, templateId);
  const pages = Object.values(variant.pages);
  return {
    sizeKey: variant.sizeKey,
    status: variant.status,
    hasVariant: true,
    needsReviewCount: pages.filter((meta) => meta.needsReview || meta.baseChanged).length,
    lockedCount: pages.filter((meta) => meta.adaptation === "locked").length,
    baseChangedCount: outOfDate.length,
    issueCount: issueCounts.total,
    pageCount: variant.document.spreads.reduce((sum, spread) => sum + spread.pages.length, 0),
    outOfDatePageKeys: outOfDate,
    variantCriticalIssues: issueCounts.critical,
    variantWarningIssues: issueCounts.warning,
    offered: templateVariantIsOffered(variant, options.offerAutoAdaptedSizes ?? false),
  };
}
