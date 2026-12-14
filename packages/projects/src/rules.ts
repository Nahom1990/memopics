import { z } from "zod";

export const sizeKeys = ["20x20", "8x10", "a5", "a4"] as const;
export const bindingKeys = ["layflat", "hardcover", "wireo"] as const;
export const coverKeys = ["softcover", "photo-wrap", "linen"] as const;

export type SizeKey = (typeof sizeKeys)[number];
export type BindingKey = (typeof bindingKeys)[number];
export type CoverKey = (typeof coverKeys)[number];

export interface SizeRule {
  key: SizeKey;
  label: string;
  trimWidthMm: number;
  trimHeightMm: number;
  bleedMm: number;
  safeMm: number;
  gutterMm: number;
}

export interface BindingRule {
  key: BindingKey;
  label: string;
  description: string;
  minPages: number;
  maxPages: number;
  pageStep: number;
  allowedSizes: SizeKey[];
  pageModel: "spreads" | "pairs" | "single";
  /**
   * Configured cover spine width in millimetres. Wire-O has no spine. This is
   * the single source used by cover geometry, documents and pre-flight; a
   * future page-count formula can replace the constant without changing the
   * document contract.
   */
  spineWidthMm: number;
}

export interface CoverRule {
  key: CoverKey;
  label: string;
  allowedBindings: BindingKey[];
}

export interface PrinterRule {
  /** A3+ sheet, landscape orientation. Covers are rotated when needed. */
  maxPaperWidthMm: number;
  maxPaperHeightMm: number;
  coverTurnInMm: number;
  paperThicknessMmPerPage: number;
}

export interface DpiRule {
  good: number;
  caution: number;
}

export interface UploadRule {
  minPhotos: number;
  maxPhotos: number;
  maxFileBytes: number;
  partSizeBytes: number;
  maxPartCount: number;
  fileConcurrency: number;
  partConcurrency: number;
  retryAttempts: number;
  retryBaseMs: number;
  retryMaxMs: number;
  retryJitter: number;
}

export interface RetentionRule {
  guestDraftDays: number;
  abandonedUploadHours: number;
}

export interface ProductRules {
  sizes: SizeRule[];
  bindings: BindingRule[];
  covers: CoverRule[];
  printer: PrinterRule;
  dpi: DpiRule;
  upload: UploadRule;
  retention: RetentionRule;
  nearDuplicateHammingDistance: number;
}

/**
 * Default product data. It lives in a shared package rather than components so
 * the API, worker, web app and future admin can read the same rules. The API
 * exposes the safe subset through /v1/project-config.
 */
export const defaultProductRules: ProductRules = {
  sizes: [
    {
      key: "20x20",
      label: "20 × 20 cm",
      trimWidthMm: 200,
      trimHeightMm: 200,
      bleedMm: 3,
      safeMm: 5,
      gutterMm: 10,
    },
    {
      key: "8x10",
      label: "8 × 10 in",
      trimWidthMm: 203.2,
      trimHeightMm: 254,
      bleedMm: 3,
      safeMm: 5,
      gutterMm: 10,
    },
    {
      key: "a5",
      label: "A5 portrait",
      trimWidthMm: 148,
      trimHeightMm: 210,
      bleedMm: 3,
      safeMm: 5,
      gutterMm: 10,
    },
    {
      key: "a4",
      label: "A4 portrait",
      trimWidthMm: 210,
      trimHeightMm: 297,
      bleedMm: 3,
      safeMm: 5,
      gutterMm: 10,
    },
  ],
  bindings: [
    {
      key: "layflat",
      label: "Lay-flat",
      description: "Full-bleed spreads that open flat. Sold in spreads.",
      minPages: 20,
      maxPages: 120,
      pageStep: 2,
      allowedSizes: ["20x20", "8x10", "a5", "a4"],
      pageModel: "spreads",
      spineWidthMm: 10,
    },
    {
      key: "hardcover",
      label: "Classic hardcover",
      description: "Perfect-bound pages in a printed hard cover.",
      minPages: 24,
      maxPages: 200,
      pageStep: 2,
      allowedSizes: ["20x20", "8x10", "a5", "a4"],
      pageModel: "pairs",
      spineWidthMm: 10,
    },
    {
      key: "wireo",
      label: "Wire-O",
      description: "Everyday spiral binding. Single pages with a hole margin.",
      minPages: 20,
      maxPages: 120,
      pageStep: 1,
      allowedSizes: ["20x20", "8x10", "a5"],
      pageModel: "single",
      spineWidthMm: 0,
    },
  ],
  covers: [
    {
      key: "softcover",
      label: "Soft cover",
      allowedBindings: ["layflat", "hardcover", "wireo"],
    },
    {
      key: "photo-wrap",
      label: "Printed photo wrap",
      allowedBindings: ["layflat", "hardcover"],
    },
    {
      key: "linen",
      label: "Linen with window",
      allowedBindings: ["hardcover"],
    },
  ],
  printer: {
    maxPaperWidthMm: 483,
    maxPaperHeightMm: 329,
    coverTurnInMm: 12,
    paperThicknessMmPerPage: 0.06,
  },
  dpi: { good: 200, caution: 150 },
  upload: {
    minPhotos: 20,
    maxPhotos: 600,
    maxFileBytes: 50 * 1024 * 1024,
    partSizeBytes: 6 * 1024 * 1024,
    maxPartCount: 10_000,
    fileConcurrency: 3,
    partConcurrency: 3,
    retryAttempts: 4,
    retryBaseMs: 500,
    retryMaxMs: 30_000,
    retryJitter: 0.25,
  },
  retention: { guestDraftDays: 30, abandonedUploadHours: 24 },
  nearDuplicateHammingDistance: 8,
};

export const productConfigSchema = z.object({
  size: z.enum(sizeKeys),
  binding: z.enum(bindingKeys),
  cover: z.enum(coverKeys),
  pageCount: z.number().int().min(4).max(400),
});

export type ProductConfig = z.infer<typeof productConfigSchema>;

export interface RuleIssue {
  field: "size" | "binding" | "cover" | "pageCount" | "coverWrap";
  code: string;
  message: string;
}

export function getSize(key: SizeKey, rules: ProductRules = defaultProductRules): SizeRule {
  const size = rules.sizes.find((entry) => entry.key === key);
  if (!size) throw new Error(`Unknown size: ${key}`);
  return size;
}

let configuredSpineWidths: Partial<Record<BindingKey, number>> = {};
let configuredMinSpineTextWidthMm: number | null = null;

/**
 * Applies runtime print settings (for example from the admin print settings
 * page). Only the shared default rules pick up these overrides; callers that
 * pass bespoke rules keep full control. Wire-O is always forced to 0 mm.
 */
export function configurePrintSettings(
  input: {
    bindings?: Partial<Record<BindingKey, number>> | undefined;
    minSpineTextWidthMm?: number | undefined;
  } | null,
): void {
  if (!input) {
    configuredSpineWidths = {};
    configuredMinSpineTextWidthMm = null;
    return;
  }
  const next: Partial<Record<BindingKey, number>> = {};
  for (const key of bindingKeys) {
    const value = input.bindings?.[key];
    if (key === "wireo") next.wireo = 0;
    else if (typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100) {
      next[key] = value;
    }
  }
  configuredSpineWidths = next;
  configuredMinSpineTextWidthMm =
    typeof input.minSpineTextWidthMm === "number" &&
    Number.isFinite(input.minSpineTextWidthMm) &&
    input.minSpineTextWidthMm >= 0 &&
    input.minSpineTextWidthMm <= 100
      ? input.minSpineTextWidthMm
      : null;
}

/** Current runtime overrides, primarily for tests and diagnostics. */
export function configuredPrintSettings(): {
  bindings: Partial<Record<BindingKey, number>>;
  minSpineTextWidthMm: number | null;
} {
  return {
    bindings: { ...configuredSpineWidths },
    minSpineTextWidthMm: configuredMinSpineTextWidthMm,
  };
}

export function minimumSpineTextWidthMm(rules: ProductRules = defaultProductRules): number {
  if (rules === defaultProductRules && configuredMinSpineTextWidthMm !== null) {
    return configuredMinSpineTextWidthMm;
  }
  return 6;
}

export function getBinding(
  key: BindingKey,
  rules: ProductRules = defaultProductRules,
): BindingRule {
  const binding = rules.bindings.find((entry) => entry.key === key);
  if (!binding) throw new Error(`Unknown binding: ${key}`);
  if (key === "wireo") {
    return binding.spineWidthMm === 0 ? binding : { ...binding, spineWidthMm: 0 };
  }
  const override = rules === defaultProductRules ? configuredSpineWidths[key] : undefined;
  return override === undefined ? binding : { ...binding, spineWidthMm: override };
}

export function getCover(key: CoverKey, rules: ProductRules = defaultProductRules): CoverRule {
  const cover = rules.covers.find((entry) => entry.key === key);
  if (!cover) throw new Error(`Unknown cover: ${key}`);
  return cover;
}

export function coverWrapMm(
  config: Pick<ProductConfig, "size" | "binding" | "pageCount">,
  rules: ProductRules = defaultProductRules,
): { widthMm: number; heightMm: number; spineMm: number } {
  const size = getSize(config.size, rules);
  const spineMm = getBinding(config.binding, rules).spineWidthMm;
  const widthMm =
    size.trimWidthMm * 2 + spineMm + size.bleedMm * 2 + rules.printer.coverTurnInMm * 2;
  const heightMm = size.trimHeightMm + size.bleedMm * 2 + rules.printer.coverTurnInMm * 2;

  return { widthMm, heightMm, spineMm };
}

export function coverWrapFits(
  config: Pick<ProductConfig, "size" | "binding" | "pageCount">,
  rules: ProductRules = defaultProductRules,
): boolean {
  const wrap = coverWrapMm(config, rules);
  const longSide = Math.max(wrap.widthMm, wrap.heightMm);
  const shortSide = Math.min(wrap.widthMm, wrap.heightMm);
  const printerLong = Math.max(rules.printer.maxPaperWidthMm, rules.printer.maxPaperHeightMm);
  const printerShort = Math.min(rules.printer.maxPaperWidthMm, rules.printer.maxPaperHeightMm);
  return longSide <= printerLong && shortSide <= printerShort;
}

export function validateProductConfig(
  input: ProductConfig,
  rules: ProductRules = defaultProductRules,
): RuleIssue[] {
  const issues: RuleIssue[] = [];
  const binding = rules.bindings.find((entry) => entry.key === input.binding);
  const cover = rules.covers.find((entry) => entry.key === input.cover);

  if (!binding) {
    return [{ field: "binding", code: "unknown_binding", message: "Choose a binding." }];
  }
  if (!cover) {
    return [{ field: "cover", code: "unknown_cover", message: "Choose a cover type." }];
  }
  if (!binding.allowedSizes.includes(input.size)) {
    issues.push({
      field: "size",
      code: "size_not_available",
      message: `${binding.label} is not available in ${getSize(input.size, rules).label}. Choose another size or binding.`,
    });
  }
  if (!cover.allowedBindings.includes(input.binding)) {
    issues.push({
      field: "cover",
      code: "cover_not_available",
      message: `${cover.label} is not available with ${binding.label}. Choose another cover.`,
    });
  }
  if (input.pageCount < binding.minPages) {
    issues.push({
      field: "pageCount",
      code: "below_min_pages",
      message: `${binding.label} needs at least ${binding.minPages} pages.`,
    });
  }
  if (input.pageCount > binding.maxPages) {
    issues.push({
      field: "pageCount",
      code: "above_max_pages",
      message: `${binding.label} supports up to ${binding.maxPages} pages.`,
    });
  }
  if (input.pageCount % binding.pageStep !== 0) {
    issues.push({
      field: "pageCount",
      code: "page_step",
      message: `${binding.label} pages must come in steps of ${binding.pageStep}.`,
    });
  }
  if (!coverWrapFits(input, rules)) {
    const wrap = coverWrapMm(input, rules);
    issues.push({
      field: "coverWrap",
      code: "cover_wrap_too_large",
      message: `The cover wrap is ${Math.round(wrap.widthMm)} × ${Math.round(wrap.heightMm)} mm. The printer's maximum sheet is ${rules.printer.maxPaperWidthMm} × ${rules.printer.maxPaperHeightMm} mm.`,
    });
  }
  return issues;
}

function normalise(value: string): string {
  return value
    .toLowerCase()
    .replaceAll("×", "x")
    .replaceAll("–", "-")
    .replaceAll("—", "-")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const sizeAliases: Record<string, SizeKey> = {
  "20x20 cm": "20x20",
  "20 x 20 cm": "20x20",
  "8x10 in": "8x10",
  "8 x 10 in": "8x10",
  a5: "a5",
  "a5 portrait": "a5",
  a4: "a4",
  "a4 portrait": "a4",
};

const bindingAliases: Record<string, BindingKey> = {
  "lay flat": "layflat",
  layflat: "layflat",
  "classic hardcover": "hardcover",
  hardcover: "hardcover",
  "perfect bound": "hardcover",
  "wire o": "wireo",
  "wire-o": "wireo",
  wireo: "wireo",
};

export interface TemplateProductHints {
  sizes?: string[];
  bindings?: string[];
}

/** Resolve a template's marketing metadata into a valid starting configuration. */
export function defaultProductConfig(
  hints: TemplateProductHints = {},
  rules: ProductRules = defaultProductRules,
): ProductConfig {
  const hintedBinding = hints.bindings
    ?.map((entry) => bindingAliases[normalise(entry)])
    .find((entry): entry is BindingKey => Boolean(entry));
  const binding = hintedBinding ?? "hardcover";

  const hintedSizes =
    hints.sizes
      ?.map((entry) => sizeAliases[normalise(entry)])
      .filter((entry): entry is SizeKey => Boolean(entry)) ?? [];
  const allowed = getBinding(binding, rules).allowedSizes;
  const size = hintedSizes.find((entry) => allowed.includes(entry)) ?? allowed[0] ?? "20x20";

  const cover =
    rules.covers.find((entry) => entry.allowedBindings.includes(binding))?.key ?? "softcover";
  const pageCount = getBinding(binding, rules).minPages;

  return productConfigSchema.parse({ size, binding, cover, pageCount });
}

/** Safe config for the browser. The full internal rules stay server-side. */
export function publicProductRules(rules: ProductRules = defaultProductRules) {
  return {
    sizes: rules.sizes,
    bindings: rules.bindings,
    covers: rules.covers,
    printer: rules.printer,
    dpi: rules.dpi,
    upload: rules.upload,
    minPhotos: rules.upload.minPhotos,
  };
}
