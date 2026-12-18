import { z } from "zod";

import { seedProductRules } from "./seed-catalog";

export const bindingKeys = ["layflat", "hardcover", "wireo"] as const;
export const coverKeys = ["softcover", "photo-wrap", "linen"] as const;

/** Size keys are catalog data (database-backed); they are not a closed union. */
export type SizeKey = string;
export type BindingKey = (typeof bindingKeys)[number];
export type CoverKey = (typeof coverKeys)[number];
export type SizeOrientation = "portrait" | "landscape" | "square";
export type AspectClass =
  "square" | "portrait-tall" | "portrait-standard" | "landscape-wide" | "landscape-standard";

export interface BindingPageLimits {
  minPages: number;
  maxPages: number;
  pageStep: number;
}

export interface SizeRule {
  key: SizeKey;
  label: string;
  displayName: string;
  trimWidthMm: number;
  trimHeightMm: number;
  orientation: SizeOrientation;
  aspectClass: AspectClass;
  sortOrder: number;
  marketingLabel: string;
  enabled: boolean;
  bleedMm: number;
  safeMm: number;
  /** Legacy/default gutter safe margin; per-binding values live in gutterSafeMm. */
  gutterMm: number;
  gutterSafeMm: Partial<Record<BindingKey, number>>;
  allowedBindings: BindingKey[];
  bindingLimits: Partial<Record<BindingKey, BindingPageLimits>>;
  spineWidthMmByBinding: Partial<Record<BindingKey, number>>;
  coverTurnInMm: number;
  boardOverhangMm: number;
  priceFactor: number;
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
  /** Default spine width; per-size overrides live on the size catalog row. */
  spineWidthMm: number;
}

export interface CoverRule {
  key: CoverKey;
  label: string;
  allowedBindings: BindingKey[];
}

export type EquipmentKind =
  | "sheet-fed"
  | "roll-fed"
  | "outsourced"
  | "guillotine"
  | "laminator"
  | "book-press"
  | "wire-o-binder"
  | "case-maker";

export type EquipmentStatus = "in_service" | "planned" | "retired";

export interface EquipmentRule {
  key: string;
  name: string;
  kind: EquipmentKind;
  status: EquipmentStatus;
  /** Printer: maximum sheet/roll width (short side). Finishing: primary limit. */
  maxWidthMm: number | null;
  /** Printer: maximum sheet/roll length (null = unlimited). Finishing: secondary limit. */
  maxHeightMm: number | null;
  minWidthMm: number | null;
  minHeightMm: number | null;
  marginMm: number;
  borderless: boolean;
  rotationAllowed: boolean;
  duplex: boolean;
  paperMinGsm: number | null;
  paperMaxGsm: number | null;
  notes: string;
  costFactor: number;
  sortOrder: number;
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
  equipment: EquipmentRule[];
  dpi: DpiRule;
  upload: UploadRule;
  retention: RetentionRule;
  nearDuplicateHammingDistance: number;
  paperThicknessMmPerPage: number;
  minSpineTextWidthMm: number;
}

/**
 * Active rules loaded from the database catalog/equipment tables by the API,
 * worker and web server. Package tests start from the seed rules.
 */
let activeRules: ProductRules = seedProductRules;

export function configureProductRules(rules: ProductRules): void {
  activeRules = rules;
}

export function resetProductRules(): void {
  activeRules = seedProductRules;
}

export function getProductRules(): ProductRules {
  return activeRules;
}

/** Compatibility read for callers that still import the historical name. */
export function defaultProductRules(): ProductRules {
  return activeRules;
}

export const sizeRuleSchema = z.object({
  key: z.string().min(1).max(64),
  label: z.string().min(1).max(120),
  displayName: z.string().min(1).max(120),
  trimWidthMm: z.number().positive().max(4000),
  trimHeightMm: z.number().positive().max(4000),
  orientation: z.enum(["portrait", "landscape", "square"]),
  aspectClass: z.enum([
    "square",
    "portrait-tall",
    "portrait-standard",
    "landscape-wide",
    "landscape-standard",
  ]),
  sortOrder: z.number().int().min(0).max(100_000),
  marketingLabel: z.string().min(1).max(120),
  enabled: z.boolean(),
  bleedMm: z.number().min(0).max(20),
  safeMm: z.number().min(0).max(40),
  gutterMm: z.number().min(0).max(40),
  gutterSafeMm: z.record(z.string(), z.number().min(0).max(40)),
  allowedBindings: z.array(z.enum(bindingKeys)).max(10),
  bindingLimits: z.record(
    z.string(),
    z.object({
      minPages: z.number().int().min(4).max(400),
      maxPages: z.number().int().min(4).max(400),
      pageStep: z.number().int().min(1).max(20),
    }),
  ),
  spineWidthMmByBinding: z.record(z.string(), z.number().min(0).max(100)),
  coverTurnInMm: z.number().min(0).max(40),
  boardOverhangMm: z.number().min(0).max(40),
  priceFactor: z.number().min(0).max(20),
});

export const equipmentRuleSchema = z.object({
  key: z.string().min(1).max(80),
  name: z.string().min(1).max(120),
  kind: z.enum([
    "sheet-fed",
    "roll-fed",
    "outsourced",
    "guillotine",
    "laminator",
    "book-press",
    "wire-o-binder",
    "case-maker",
  ]),
  status: z.enum(["in_service", "planned", "retired"]),
  maxWidthMm: z.number().positive().max(10_000).nullable(),
  maxHeightMm: z.number().positive().max(100_000).nullable(),
  minWidthMm: z.number().min(0).max(10_000).nullable(),
  minHeightMm: z.number().min(0).max(100_000).nullable(),
  marginMm: z.number().min(0).max(100),
  borderless: z.boolean(),
  rotationAllowed: z.boolean(),
  duplex: z.boolean(),
  paperMinGsm: z.number().positive().max(1000).nullable(),
  paperMaxGsm: z.number().positive().max(1000).nullable(),
  notes: z.string().max(1000),
  costFactor: z.number().min(0).max(20),
  sortOrder: z.number().int().min(0).max(100_000),
});

export const productConfigSchema = z.object({
  size: z.string().min(1).max(64),
  binding: z.enum(bindingKeys),
  cover: z.enum(coverKeys),
  pageCount: z.number().int().min(4).max(400),
});

export type ProductConfig = z.infer<typeof productConfigSchema>;

export interface RuleIssue {
  field: "size" | "binding" | "cover" | "pageCount" | "coverWrap" | "availability";
  code: string;
  message: string;
}

export function snapshotSizeRule(size: SizeRule): SizeRule {
  return structuredClone(size);
}

export function getSize(key: SizeKey, rules: ProductRules = getProductRules()): SizeRule {
  const size = rules.sizes.find((entry) => entry.key === key);
  if (!size) throw new Error(`Unknown size: ${key}`);
  return size;
}

export function findSize(
  key: SizeKey,
  rules: ProductRules = getProductRules(),
): SizeRule | undefined {
  return rules.sizes.find((entry) => entry.key === key);
}

let configuredSpineWidths: Partial<Record<BindingKey, number>> = {};
let configuredMinSpineTextWidthMm: number | null = null;

/** Applies persisted print-settings overrides to the active runtime rules. */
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

export function configuredPrintSettings(): {
  bindings: Partial<Record<BindingKey, number>>;
  minSpineTextWidthMm: number | null;
} {
  return {
    bindings: { ...configuredSpineWidths },
    minSpineTextWidthMm: configuredMinSpineTextWidthMm,
  };
}

export function minimumSpineTextWidthMm(rules: ProductRules = getProductRules()): number {
  if (rules === activeRules && configuredMinSpineTextWidthMm !== null) {
    return configuredMinSpineTextWidthMm;
  }
  return rules.minSpineTextWidthMm;
}

export function getBinding(key: BindingKey, rules: ProductRules = getProductRules()): BindingRule {
  const binding = rules.bindings.find((entry) => entry.key === key);
  if (!binding) throw new Error(`Unknown binding: ${key}`);
  if (key === "wireo") return { ...binding, spineWidthMm: 0 };
  if (rules === activeRules && configuredSpineWidths[key] !== undefined) {
    return { ...binding, spineWidthMm: configuredSpineWidths[key]! };
  }
  return binding;
}

/** Single spine-width function shared by cover wrap, documents and pre-flight. */
export function spineWidthForBinding(
  size: SizeRule,
  binding: BindingKey,
  rules: ProductRules = getProductRules(),
): number {
  if (binding === "wireo") return 0;
  if (rules === activeRules && configuredSpineWidths[binding] !== undefined) {
    return configuredSpineWidths[binding]!;
  }
  return size.spineWidthMmByBinding[binding] ?? getBinding(binding, rules).spineWidthMm;
}

export function getCover(key: CoverKey, rules: ProductRules = getProductRules()): CoverRule {
  const cover = rules.covers.find((entry) => entry.key === key);
  if (!cover) throw new Error(`Unknown cover: ${key}`);
  return cover;
}

export function effectivePageLimits(size: SizeRule, binding: BindingRule): BindingPageLimits {
  return (
    size.bindingLimits[binding.key] ?? {
      minPages: binding.minPages,
      maxPages: binding.maxPages,
      pageStep: binding.pageStep,
    }
  );
}

export function gutterSafeForBinding(size: SizeRule, binding: BindingKey): number {
  return size.gutterSafeMm[binding] ?? size.gutterMm;
}

export function coverWrapMm(
  config: Pick<ProductConfig, "size" | "binding" | "pageCount">,
  rules: ProductRules = getProductRules(),
): { widthMm: number; heightMm: number; spineMm: number; turnInMm: number } {
  const size = getSize(config.size, rules);
  const spineMm = spineWidthForBinding(size, config.binding, rules);
  const widthMm = size.trimWidthMm * 2 + spineMm + size.bleedMm * 2 + size.coverTurnInMm * 2;
  const heightMm = size.trimHeightMm + size.bleedMm * 2 + size.coverTurnInMm * 2;
  return { widthMm, heightMm, spineMm, turnInMm: size.coverTurnInMm };
}

export function validateProductConfig(
  input: ProductConfig,
  rules: ProductRules = getProductRules(),
): RuleIssue[] {
  const issues: RuleIssue[] = [];
  const size = rules.sizes.find((entry) => entry.key === input.size);
  const binding = rules.bindings.find((entry) => entry.key === input.binding);
  const cover = rules.covers.find((entry) => entry.key === input.cover);

  if (!size) {
    return [{ field: "size", code: "unknown_size", message: "Choose an available book size." }];
  }
  if (!binding) {
    return [{ field: "binding", code: "unknown_binding", message: "Choose a binding." }];
  }
  if (!cover) {
    return [{ field: "cover", code: "unknown_cover", message: "Choose a cover type." }];
  }
  if (!size.enabled) {
    issues.push({
      field: "size",
      code: "size_disabled",
      message: `${size.label} is not currently offered. Choose another size.`,
    });
  }
  if (!size.allowedBindings.includes(input.binding)) {
    issues.push({
      field: "size",
      code: "size_not_available",
      message: `${binding.label} is not available in ${size.label}. Choose another size or binding.`,
    });
  }
  if (!cover.allowedBindings.includes(input.binding)) {
    issues.push({
      field: "cover",
      code: "cover_not_available",
      message: `${cover.label} is not available with ${binding.label}. Choose another cover.`,
    });
  }
  const limits = effectivePageLimits(size, binding);
  if (input.pageCount < limits.minPages) {
    issues.push({
      field: "pageCount",
      code: "below_min_pages",
      message: `${binding.label} needs at least ${limits.minPages} pages.`,
    });
  }
  if (input.pageCount > limits.maxPages) {
    issues.push({
      field: "pageCount",
      code: "above_max_pages",
      message: `${binding.label} supports up to ${limits.maxPages} pages.`,
    });
  }
  if (input.pageCount % limits.pageStep !== 0) {
    issues.push({
      field: "pageCount",
      code: "page_step",
      message: `${binding.label} pages must come in steps of ${limits.pageStep}.`,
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

function resolveSizeHint(value: string, rules: ProductRules): SizeRule | undefined {
  const wanted = normalise(value);
  return rules.sizes.find(
    (size) =>
      normalise(size.key) === wanted ||
      normalise(size.label) === wanted ||
      normalise(size.displayName) === wanted ||
      normalise(size.marketingLabel) === wanted,
  );
}

/** Resolve a template's marketing metadata into a valid starting configuration. */
export function defaultProductConfig(
  hints: TemplateProductHints = {},
  rules: ProductRules = getProductRules(),
): ProductConfig {
  const hintedBinding = hints.bindings
    ?.map((entry) => bindingAliases[normalise(entry)])
    .find((entry): entry is BindingKey => Boolean(entry));
  const enabledBindings = rules.bindings.filter((binding) =>
    rules.sizes.some((size) => size.enabled && size.allowedBindings.includes(binding.key)),
  );
  const binding =
    (hintedBinding && enabledBindings.some((entry) => entry.key === hintedBinding)
      ? hintedBinding
      : enabledBindings[0]?.key) ?? rules.bindings[0]!.key;
  const bindingRule = getBinding(binding, rules);
  const allowedSizes = rules.sizes
    .filter((size) => size.enabled && size.allowedBindings.includes(binding))
    .sort((left, right) => left.sortOrder - right.sortOrder);
  const hintedSizes =
    hints.sizes
      ?.map((entry) => resolveSizeHint(entry, rules))
      .filter((entry): entry is SizeRule => Boolean(entry)) ?? [];
  const size =
    hintedSizes.find((entry) => allowedSizes.some((allowed) => allowed.key === entry.key))?.key ??
    allowedSizes[0]?.key ??
    rules.sizes[0]!.key;
  const cover =
    rules.covers.find(
      (entry) => entry.allowedBindings.includes(binding) && entry.key === "softcover",
    )?.key ??
    rules.covers.find((entry) => entry.allowedBindings.includes(binding))?.key ??
    rules.covers[0]!.key;
  const sizeRule = getSize(size, rules);
  const limits = effectivePageLimits(sizeRule, bindingRule);
  const pageCount = limits.minPages;
  return productConfigSchema.parse({ size, binding, cover, pageCount });
}

/** Safe catalog for the browser; printer/equipment details never leave the server. */
export function publicProductRules(rules: ProductRules = getProductRules()) {
  return {
    sizes: rules.sizes
      .filter((size) => size.enabled)
      .sort((left, right) => left.sortOrder - right.sortOrder)
      .map((size) => ({
        ...size,
        // Internal cost estimate is only needed server-side.
        priceFactor: size.priceFactor,
      })),
    bindings: rules.bindings.map((binding) => ({
      ...binding,
      allowedSizes: rules.sizes
        .filter((size) => size.enabled && size.allowedBindings.includes(binding.key))
        .map((size) => size.key),
    })),
    covers: rules.covers,
    dpi: rules.dpi,
    upload: rules.upload,
    minPhotos: rules.upload.minPhotos,
    nearDuplicateHammingDistance: rules.nearDuplicateHammingDistance,
  };
}

/** Recommended long-edge photo resolution at the configured good-DPI threshold. */
export function recommendedLongEdgePx(
  size: SizeRule,
  rules: ProductRules = getProductRules(),
): number {
  const longMm = Math.max(size.trimWidthMm, size.trimHeightMm);
  return Math.ceil((longMm / 25.4) * rules.dpi.good);
}
