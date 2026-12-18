import { z } from "zod";

export type {
  CatalogGroup,
  CatalogGroupChild,
  CatalogGroupsResponse,
  GroupRef,
  TemplateDetail,
  TemplatePrintDetails,
  TemplateSummary,
} from "./catalog-types";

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
  publishedVersion: z
    .object({
      version: z.number().int(),
      publishedAt: z.string().nullable(),
    })
    .nullable()
    .default(null),
  preview: z
    .object({
      version: z.number().int(),
      publishedAt: z.string().nullable(),
      document: z.record(z.string(), z.unknown()),
      photos: z.record(z.string(), z.string()).default({}),
    })
    .nullable()
    .default(null),
});

export const catalogTemplatesResponseSchema = z.object({
  items: z.array(templateSummarySchema),
  nextCursor: z.string().nullable(),
  total: z.number().int(),
});
