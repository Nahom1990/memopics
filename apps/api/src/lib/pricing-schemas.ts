import { priceListSchema } from "@photobook/pricing";
import { z } from "zod";

import { problemSchema } from "../schemas";

export const pricingIssueSchema = z.object({
  code: z.string(),
  severity: z.enum(["error", "warning"]),
  path: z.string(),
  message: z.string(),
});

export const pricingProblemSchema = problemSchema.extend({
  code: z.string().optional(),
  issues: z.array(pricingIssueSchema).optional(),
});

export const priceVersionMetaSchema = z.object({
  id: z.string(),
  version: z.number().int().positive(),
  status: z.enum(["draft", "published"]),
  changeSummary: z.string().nullable(),
  createdBy: z.string().nullable(),
  publishedBy: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  publishedAt: z.string().nullable(),
  isActive: z.boolean(),
});

export const pricingAccessSchema = z.object({
  role: z.enum(["designer", "admin"]),
  canViewPrices: z.boolean(),
  canEdit: z.boolean(),
});

export const quoteLineSchema = z.object({
  code: z.enum(["paper", "binding", "cover", "premium_board", "extra"]),
  key: z.string(),
  label: z.string(),
  quantity: z.number().int().min(0),
  unitMinor: z.number().int().min(0),
  amountMinor: z.number().int().min(0),
  basis: z.enum(["per_book", "per_page", "per_spread", "per_sheet", "flat"]),
});

export const quoteWarningSchema = z.object({
  code: z.literal("prices_unreviewed"),
  message: z.string(),
});

export const quoteResultSchema = z.object({
  currency: z.string(),
  locale: z.string(),
  pageCount: z.number().int(),
  sheets: z.number().int(),
  lines: z.array(quoteLineSchema),
  subtotalMinor: z.number().int(),
  roundingMinor: z.number().int(),
  totalMinor: z.number().int(),
  depositMinor: z.number().int(),
  balanceMinor: z.number().int(),
  selections: z.object({
    paperKey: z.string(),
    bindingVariantKey: z.string(),
    coverVariantKey: z.string(),
    premiumBoard: z.boolean(),
    extras: z.array(z.string()),
  }),
  warnings: z.array(quoteWarningSchema),
});

export const bankAccountFields = {
  bankName: z.string().min(1).max(160),
  accountName: z.string().min(1).max(160),
  accountNumber: z.string().min(1).max(120),
  branch: z.string().max(200).default(""),
  instructions: z.string().max(500).default(""),
  active: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(10_000).default(0),
};

export const bankAccountCreateSchema = z.object(bankAccountFields).strict();

export const bankAccountUpdateSchema = z
  .object({
    bankName: z.string().min(1).max(160).optional(),
    accountName: z.string().min(1).max(160).optional(),
    accountNumber: z.string().min(1).max(120).optional(),
    branch: z.string().max(200).optional(),
    instructions: z.string().max(500).optional(),
    active: z.boolean().optional(),
    sortOrder: z.number().int().min(0).max(10_000).optional(),
  })
  .strict()
  .refine((value) => Object.values(value).some((entry) => entry !== undefined), {
    message: "Provide at least one field to update.",
  });

export const publicBankAccountSchema = z.object({
  id: z.string(),
  bankName: z.string(),
  accountName: z.string(),
  accountNumber: z.string(),
  branch: z.string(),
  instructions: z.string(),
  active: z.boolean(),
  sortOrder: z.number().int(),
});

export const adminBankAccountSchema = publicBankAccountSchema.extend({
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const pricingGrantSchema = z.object({
  id: z.string(),
  userId: z.string(),
  email: z.string(),
  name: z.string().nullable(),
  canViewPrices: z.boolean(),
  grantedBy: z.string().nullable(),
  grantedByEmail: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const designerUserSchema = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string().nullable(),
});

export const pricingAuditSchema = z.object({
  id: z.string(),
  action: z.string(),
  entityType: z.string(),
  entityId: z.string().nullable(),
  actorEmail: z.string().nullable(),
  metadata: z.record(z.string(), z.unknown()),
  createdAt: z.string(),
});

export const pricingValidationSchema = z.object({
  active: z.array(pricingIssueSchema),
  draft: z.array(pricingIssueSchema),
});

export const pricingOverviewSchema = z.object({
  access: pricingAccessSchema,
  active: priceVersionMetaSchema.nullable(),
  draft: priceVersionMetaSchema.nullable(),
  activeDocument: priceListSchema.nullable(),
  draftDocument: priceListSchema.nullable(),
  validation: pricingValidationSchema,
  versions: z.array(priceVersionMetaSchema),
  sizes: z.array(z.object({ key: z.string(), label: z.string() })),
  designers: z.array(designerUserSchema),
  bankAccounts: z.array(adminBankAccountSchema),
  grants: z.array(pricingGrantSchema),
  audit: z.array(pricingAuditSchema),
});

export const publicActivePricingSchema = z.object({
  list: z.object({ key: z.string(), name: z.string() }),
  version: priceVersionMetaSchema,
  document: priceListSchema,
  bankAccounts: z.array(publicBankAccountSchema),
  warnings: z.array(quoteWarningSchema),
});

export const pricingDraftResponseSchema = z.object({
  draft: priceVersionMetaSchema,
  document: priceListSchema,
  validation: z.array(pricingIssueSchema),
});

export const pricingPublishResponseSchema = z.object({
  version: priceVersionMetaSchema,
  activeDocument: priceListSchema,
  validation: z.array(pricingIssueSchema),
});

export const pricingVersionDetailSchema = z.object({
  version: priceVersionMetaSchema,
  document: priceListSchema,
});

export const pricingDiffResponseSchema = z.object({
  from: priceVersionMetaSchema,
  to: priceVersionMetaSchema,
  entries: z.array(
    z.object({
      path: z.string(),
      kind: z.enum(["added", "removed", "changed"]),
      before: z.unknown().optional(),
      after: z.unknown().optional(),
    }),
  ),
});

export const pricingDraftDeleteResponseSchema = z.object({
  deleted: z.boolean(),
});

export const pricingGrantDeleteResponseSchema = z.object({
  removed: z.boolean(),
});

export const bankAccountDeleteResponseSchema = z.object({
  deleted: z.boolean(),
});

export const pricingGrantPutSchema = z
  .object({ canViewPrices: z.boolean().default(true) })
  .strict();

export const pricingAuditResponseSchema = z.object({
  items: z.array(pricingAuditSchema),
});
