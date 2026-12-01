import { z } from "zod";

export const problemSchema = z.object({
  type: z.string(),
  title: z.string(),
  status: z.number().int(),
  detail: z.string(),
  instance: z.string(),
  requestId: z.string(),
  errors: z
    .array(
      z.object({
        path: z.string(),
        message: z.string(),
      }),
    )
    .optional(),
});

export const problemResponses = {
  400: problemSchema,
  401: problemSchema,
  403: problemSchema,
  404: problemSchema,
  409: problemSchema,
  429: problemSchema,
  500: problemSchema,
  503: problemSchema,
} as const;

export const groupRefSchema = z.object({
  key: z.string(),
  slug: z.string(),
  name: z.string(),
});

export const catalogGroupSchema = groupRefSchema.extend({
  description: z.string().nullable(),
  kind: z.enum(["group", "subgroup"]),
  templateCount: z.number().int(),
  children: z.array(
    groupRefSchema.extend({
      description: z.string().nullable(),
      templateCount: z.number().int(),
    }),
  ),
});

export const catalogGroupsResponseSchema = z.object({
  items: z.array(catalogGroupSchema),
});

export const seriesSummarySchema = z.object({
  key: z.string(),
  slug: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  heroImageUrl: z.string().nullable(),
  templateCount: z.number().int(),
});

export const catalogSeriesResponseSchema = z.object({
  items: z.array(seriesSummarySchema),
});

export const templateSummarySchema = z.object({
  id: z.string(),
  key: z.string(),
  slug: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  coverImageUrl: z.string(),
  priceFromMinor: z.number().int(),
  currency: z.string(),
  priceFormatted: z.string(),
  isCustom: z.boolean(),
  series: groupRefSchema,
  groups: z.array(groupRefSchema),
});

export const templateDetailSchema = templateSummarySchema.extend({
  metadata: z.record(z.string(), z.unknown()),
});

export const catalogTemplatesResponseSchema = z.object({
  items: z.array(templateSummarySchema),
  nextCursor: z.string().nullable(),
  total: z.number().int(),
});

export const templateParamsSchema = z.object({
  slug: z.string().min(1).max(120),
});

export const catalogTemplatesQuerySchema = z.object({
  group: z.string().min(1).max(120).optional(),
  series: z.string().min(1).max(120).optional(),
  q: z.string().min(1).max(120).optional(),
  limit: z.coerce.number().int().min(1).max(48).default(24),
  cursor: z.string().min(1).max(512).optional(),
});

export const faqItemSchema = z.object({
  question: z.string(),
  answer: z.string(),
});

export const contentResponseSchema = z.object({
  settings: z.record(z.string(), z.unknown()),
  faq: z.array(faqItemSchema),
  about: z.record(z.string(), z.unknown()),
});

export const aboutResponseSchema = z.object({
  about: z.record(z.string(), z.unknown()),
});

export const faqResponseSchema = z.object({
  faq: z.array(faqItemSchema),
});

export const settingsResponseSchema = z.object({
  settings: z.record(z.string(), z.unknown()),
});

export const userSummarySchema = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string().nullable(),
  role: z.enum(["customer", "designer", "admin"]),
  twoFactorEnabled: z.boolean(),
});

export const sessionResponseSchema = z.object({
  session: z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("user"),
      role: z.enum(["customer", "designer", "admin"]),
      user: userSummarySchema,
    }),
    z.object({
      kind: z.literal("guest"),
      role: z.literal("guest"),
      guestSessionId: z.string(),
    }),
    z.object({
      kind: z.literal("anonymous"),
      role: z.literal("guest"),
    }),
  ]),
});

export const guestResponseSchema = z.object({
  created: z.boolean(),
  expiresAt: z.string(),
});

export const claimGuestResponseSchema = z.object({
  claimed: z.boolean(),
});

export const adminWhoamiResponseSchema = z.object({
  user: userSummarySchema,
  note: z.string(),
});

export type Problem = z.infer<typeof problemSchema>;
export type CatalogTemplatesQuery = z.infer<typeof catalogTemplatesQuerySchema>;
