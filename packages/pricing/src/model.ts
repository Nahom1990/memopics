import { z } from "zod";

export const projectBindingKeys = ["layflat", "hardcover", "wireo"] as const;
export const projectCoverKeys = ["softcover", "photo-wrap", "linen"] as const;

export type ProjectBindingKey = (typeof projectBindingKeys)[number];
export type ProjectCoverKey = (typeof projectCoverKeys)[number];

export const pricingRoundingModes = ["none", "nearest_100", "nearest_1000"] as const;
export type PricingRoundingMode = (typeof pricingRoundingModes)[number];

export const pricingBasisValues = ["per_book", "per_page", "per_spread"] as const;
export type PricingBasis = (typeof pricingBasisValues)[number];

export const minorSchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
export const pricingKeySchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9][a-z0-9-]*$/, "Use lowercase letters, numbers and hyphens.");

export const projectBindingSchema = z.enum(projectBindingKeys);
export const projectCoverSchema = z.enum(projectCoverKeys);
export const pricingRoundingModeSchema = z.enum(pricingRoundingModes);
export const pricingBasisSchema = z.enum(pricingBasisValues);

export const paperSizePriceSchema = z
  .object({
    sheetMinor: minorSchema,
    spreadMinor: minorSchema.nullable().default(null),
  })
  .strict();

export const paperPriceSchema = z
  .object({
    key: pricingKeySchema,
    name: z.string().min(1).max(120),
    gsm: z.number().int().min(40).max(1000).default(170),
    active: z.boolean().default(true),
    sortOrder: z.number().int().min(0).max(10_000).default(0),
    prices: z.record(z.string().min(1).max(64), paperSizePriceSchema).default({}),
  })
  .strict();

export const bindingPriceSchema = z
  .object({
    key: pricingKeySchema,
    name: z.string().min(1).max(120),
    projectBinding: projectBindingSchema,
    baseFeeMinor: minorSchema,
    usesSpreadPricing: z.boolean().default(false),
    minPages: z.number().int().min(4).max(400),
    maxPages: z.number().int().min(4).max(400),
    pageStep: z.number().int().min(1).max(20),
    active: z.boolean().default(true),
    isDefault: z.boolean().default(false),
    sortOrder: z.number().int().min(0).max(10_000).default(0),
  })
  .strict();

export const coverPriceSchema = z
  .object({
    key: pricingKeySchema,
    name: z.string().min(1).max(120),
    projectCover: projectCoverSchema,
    feeMinor: minorSchema,
    active: z.boolean().default(true),
    isDefault: z.boolean().default(false),
    sortOrder: z.number().int().min(0).max(10_000).default(0),
  })
  .strict();

export const premiumBoardPriceSchema = z
  .object({
    enabled: z.boolean().default(false),
    name: z.string().min(1).max(120),
    rateMinor: minorSchema,
    basis: pricingBasisSchema,
  })
  .strict();

export const extraPriceSchema = z
  .object({
    key: pricingKeySchema,
    name: z.string().min(1).max(120),
    description: z.string().max(400).default(""),
    priceMinor: minorSchema,
    basis: pricingBasisSchema,
    active: z.boolean().default(true),
    sortOrder: z.number().int().min(0).max(10_000).default(0),
  })
  .strict();

export const pricingSettingsSchema = z
  .object({
    currency: z
      .string()
      .length(3)
      .regex(/^[A-Z]{3}$/, "Use an ISO 4217 currency code such as ETB."),
    locale: z.string().min(2).max(35),
    depositPercent: z.number().int().min(0).max(100),
    balancePercent: z.number().int().min(0).max(100),
    rounding: pricingRoundingModeSchema,
    pricesReviewed: z.boolean(),
  })
  .strict();

export const priceListSchema = z
  .object({
    papers: z.array(paperPriceSchema).min(1),
    bindings: z.array(bindingPriceSchema).min(1),
    covers: z.array(coverPriceSchema).min(1),
    premiumBoard: premiumBoardPriceSchema,
    extras: z.array(extraPriceSchema),
    settings: pricingSettingsSchema,
  })
  .strict();

export type PaperSizePrice = z.infer<typeof paperSizePriceSchema>;
export type PaperPrice = z.infer<typeof paperPriceSchema>;
export type BindingPrice = z.infer<typeof bindingPriceSchema>;
export type CoverPrice = z.infer<typeof coverPriceSchema>;
export type PremiumBoardPrice = z.infer<typeof premiumBoardPriceSchema>;
export type ExtraPrice = z.infer<typeof extraPriceSchema>;
export type PricingSettings = z.infer<typeof pricingSettingsSchema>;
export type PriceList = z.infer<typeof priceListSchema>;

export interface QuoteInput {
  pageCount: number;
  size: string;
  binding: ProjectBindingKey;
  cover: ProjectCoverKey;
  paperKey?: string | null;
  bindingVariantKey?: string | null;
  coverVariantKey?: string | null;
  premiumBoard?: boolean;
  extras?: string[];
}

export const quoteInputSchema = z
  .object({
    pageCount: z.number().int().min(4).max(400),
    size: z.string().min(1).max(64),
    binding: projectBindingSchema,
    cover: projectCoverSchema,
    paperKey: z.string().min(1).max(64).optional(),
    bindingVariantKey: z.string().min(1).max(64).optional(),
    coverVariantKey: z.string().min(1).max(64).optional(),
    premiumBoard: z.boolean().default(false),
    extras: z.array(z.string().min(1).max(64)).max(50).default([]),
  })
  .strict();

export type QuoteLineCode = "paper" | "binding" | "cover" | "premium_board" | "extra";
export type QuoteLineBasis = PricingBasis | "per_sheet" | "flat";

export interface QuoteLine {
  code: QuoteLineCode;
  key: string;
  label: string;
  quantity: number;
  unitMinor: number;
  amountMinor: number;
  basis: QuoteLineBasis;
}

export interface QuoteWarning {
  code: "prices_unreviewed";
  message: string;
}

export interface QuoteResult {
  currency: string;
  locale: string;
  pageCount: number;
  sheets: number;
  lines: QuoteLine[];
  subtotalMinor: number;
  roundingMinor: number;
  totalMinor: number;
  depositMinor: number;
  balanceMinor: number;
  selections: {
    paperKey: string;
    bindingVariantKey: string;
    coverVariantKey: string;
    premiumBoard: boolean;
    extras: string[];
  };
  warnings: QuoteWarning[];
}

export type PricingIssueSeverity = "error" | "warning";

export interface PricingIssue {
  code: string;
  severity: PricingIssueSeverity;
  path: string;
  message: string;
}

export interface PricingProject {
  size: string;
  binding: ProjectBindingKey;
  cover: ProjectCoverKey;
  pageCount: number;
}

export interface PaperOption {
  key: string;
  label: string;
  gsm: number;
  available: boolean;
  selected: boolean;
  sheetMinor: number | null;
  spreadMinor: number | null;
  unitMinor: number | null;
}

export interface BindingOption {
  key: string;
  label: string;
  projectBinding: ProjectBindingKey;
  baseFeeMinor: number;
  usesSpreadPricing: boolean;
  available: boolean;
  selected: boolean;
}

export interface CoverOption {
  key: string;
  label: string;
  projectCover: ProjectCoverKey;
  feeMinor: number;
  available: boolean;
  selected: boolean;
}

export interface ExtraOption {
  key: string;
  label: string;
  description: string;
  basis: PricingBasis;
  priceMinor: number;
  chargeMinor: number;
  available: boolean;
  selected: boolean;
}

export interface ListOptionsResult {
  currency: string;
  locale: string;
  size: string;
  binding: ProjectBindingKey;
  cover: ProjectCoverKey;
  pageCount: number;
  defaultPaperKey: string | null;
  papers: PaperOption[];
  bindings: BindingOption[];
  covers: CoverOption[];
  premiumBoard: {
    name: string;
    available: boolean;
    basis: PricingBasis;
    rateMinor: number;
    chargeMinor: number;
    selected: false;
  };
  extras: ExtraOption[];
  fromMinor: number | null;
  unavailableReason?: string;
  warnings: QuoteWarning[];
}

export interface PriceDiffEntry {
  path: string;
  kind: "added" | "removed" | "changed";
  before?: unknown;
  after?: unknown;
}
