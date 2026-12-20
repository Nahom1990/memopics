import { bindingKeys, coverKeys } from "@photobook/projects";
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
  availableSizes: z.array(z.object({ key: z.string(), label: z.string() })).default([]),
  series: groupRefSchema,
  groups: z.array(groupRefSchema),
});

export const templateVersionInfoSchema = z.object({
  version: z.number().int(),
  publishedAt: z.string().nullable(),
});

export const templateDetailSchema = templateSummarySchema.extend({
  metadata: z.record(z.string(), z.unknown()),
  publishedVersion: templateVersionInfoSchema.nullable(),
  preview: z
    .object({
      version: z.number().int(),
      publishedAt: z.string().nullable(),
      document: z.record(z.string(), z.unknown()),
      photos: z.record(z.string(), z.string()).default({}),
    })
    .nullable(),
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
  twoFactorVerified: z.boolean(),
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

export const productConfigSchema = z.object({
  size: z.string().min(1).max(64),
  binding: z.enum(bindingKeys),
  cover: z.enum(coverKeys),
  pageCount: z.number().int().min(4).max(400),
});

export const createProjectSchema = z.object({
  templateSlug: z.string().min(1).max(120).optional(),
  title: z.string().min(1).max(120).optional(),
  config: productConfigSchema,
  autoFill: z.boolean().default(true),
});

export const updateProjectSchema = z
  .object({
    title: z.string().min(1).max(120).optional(),
    config: productConfigSchema.optional(),
    autoFill: z.boolean().optional(),
  })
  .refine(
    (value) =>
      value.title !== undefined || value.config !== undefined || value.autoFill !== undefined,
    {
      message: "Provide a title, product configuration or auto-fill choice to update.",
    },
  );

export const projectParamsSchema = z.object({
  id: z.string().uuid(),
});

export const shareLinkParamsSchema = z.object({
  id: z.string().uuid(),
  shareId: z.string().uuid(),
});

export const publicShareParamsSchema = z.object({
  token: z.string().min(20).max(200),
});

export const uploadParamsSchema = z.object({
  id: z.string().uuid(),
  uploadId: z.string().uuid(),
});

export const photoParamsSchema = z.object({
  id: z.string().uuid(),
});

export const photoStateSchema = z.enum(["uploading", "processing", "ready", "warning", "failed"]);

export const photoWarningSchema = z.object({
  code: z.string(),
  message: z.string(),
});

export const photoSummarySchema = z.object({
  id: z.string(),
  state: photoStateSchema,
  filename: z.string(),
  width: z.number().int().nullable(),
  height: z.number().int().nullable(),
  warnings: z.array(photoWarningSchema),
  failureReason: z.string().nullable(),
  thumbUrl: z.string().nullable(),
  previewUrl: z.string().nullable(),
  createdAt: z.string(),
  capturedAt: z.string().nullable(),
  blurScore: z.number().nullable().default(null),
  dpi: z.record(z.string(), z.unknown()),
});

export const projectSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  status: z.enum(["draft", "archived"]),
  template: z
    .object({
      id: z.string(),
      slug: z.string(),
      name: z.string(),
      coverImageUrl: z.string(),
    })
    .nullable(),
  productConfig: productConfigSchema.nullable(),
  photoCount: z.number().int(),
  readyCount: z.number().int(),
  warningCount: z.number().int(),
  failedCount: z.number().int(),
  lastEditedAt: z.string(),
  createdAt: z.string(),
  thumbnailUrl: z.string().nullable(),
  autoFill: z.boolean().default(true),
  ownerEmail: z.string().nullable().default(null),
  staffLocked: z.boolean().default(false),
});

export const projectDetailSchema = projectSummarySchema.extend({
  photos: z.array(photoSummarySchema),
  staffMode: z.boolean().default(false),
  lastStaffEdit: z
    .object({ email: z.string(), role: z.string(), at: z.string(), summary: z.string() })
    .nullable()
    .default(null),
  activity: z
    .array(
      z.object({
        id: z.string(),
        type: z.string(),
        summary: z.string(),
        actorEmail: z.string().nullable(),
        actorRole: z.string().nullable(),
        createdAt: z.string(),
      }),
    )
    .default([]),
});

export const documentBodySchema = z.object({
  document: z.unknown(),
});

export const documentPatchSchema = z.object({
  op: z.enum(["replace", "add", "remove"]),
  path: z.array(z.union([z.string(), z.number().int().min(0)])).min(1),
  value: z.unknown().optional(),
});

export const documentPatchBodySchema = z.object({
  patches: z.array(documentPatchSchema).min(1).max(10_000),
});

export const documentResponseSchema = z.object({
  document: z.record(z.string(), z.unknown()),
  revision: z.number().int().min(1),
  updatedAt: z.string(),
});

export const sizeChangePayloadSchema = z.object({
  fromSize: z.string(),
  toSize: z.string(),
  fromLabel: z.string(),
  toLabel: z.string(),
  mode: z.enum(["template-variant", "geometric"]),
  tier: z.string().nullable(),
  mappedTemplateElements: z.number().int(),
  mappedCustomerElements: z.number().int(),
  flaggedPages: z.number().int(),
  flaggedPageKeys: z.array(z.string()).default([]),
  revision: z.number().int(),
  adaptation: z.object({
    status: z.enum(["adapted", "rejected"]),
    tier: z.enum(["uniform", "constraint", "relayout"]).nullable(),
    quality: z.object({
      score: z.number(),
      label: z.enum(["excellent", "good", "fair", "poor"]),
      errors: z.number().int(),
      warnings: z.number().int(),
      info: z.number().int(),
    }),
    issueCount: z.number().int(),
    issues: z.array(
      z.object({
        code: z.string(),
        severity: z.string(),
        message: z.string(),
        path: z.string(),
        elementId: z.string().optional(),
        spreadId: z.string().optional(),
      }),
    ),
  }),
});

export const sizeChangeResponseSchema = documentResponseSchema.extend({
  project: projectDetailSchema,
  sizeChange: sizeChangePayloadSchema,
});

export const projectSizeOptionSchema = z.object({
  sizeKey: z.string(),
  label: z.string(),
  orientation: z.enum(["portrait", "landscape", "square"]),
  trimWidthMm: z.number(),
  trimHeightMm: z.number(),
  current: z.boolean(),
  available: z.boolean(),
  offered: z.boolean(),
  reason: z.string().nullable(),
});

export const projectSizeOptionsResponseSchema = z.object({
  projectId: z.string(),
  baseSizeId: z.string(),
  currentSize: z.string(),
  binding: z.string(),
  coverType: z.string(),
  pageCount: z.number().int(),
  options: z.array(projectSizeOptionSchema),
});

export const projectSizeChangeContextResponseSchema = z.object({
  projectId: z.string(),
  targetSize: z.string(),
  currentSize: z.string(),
  baseSizeId: z.string(),
  sourceVariantDocument: z.record(z.string(), z.unknown()).nullable(),
  targetVariantDocument: z.record(z.string(), z.unknown()).nullable(),
  targetVariantFlaggedPageKeys: z.array(z.string()),
});

export const documentConflictSchema = problemSchema.extend({
  currentRevision: z.number().int().min(0),
  document: z.record(z.string(), z.unknown()).nullable(),
});

export const documentVersionsResponseSchema = z.object({
  items: z.array(
    z.object({
      revision: z.number().int().min(1),
      createdAt: z.string(),
      actorEmail: z.string().nullable().default(null),
      actorRole: z.string().nullable().default(null),
      label: z.string().default("Autosave snapshot"),
    }),
  ),
});

export const projectDetailLockSchema = z.object({
  locked: z.boolean(),
  lockedAt: z.string().nullable(),
});

export const preflightIssueSchema = z.object({
  id: z.string(),
  code: z.string(),
  severity: z.enum(["critical", "warning", "info"]),
  message: z.string(),
  remedy: z.string(),
  path: z.string(),
  spreadId: z.string().optional(),
  pageIndex: z.number().int().min(0).optional(),
  elementId: z.string().optional(),
  photoId: z.string().optional(),
  fixable: z.boolean(),
  meta: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
});

export const preflightBodySchema = z.object({
  /** Optional unsaved document for live checks; otherwise the saved one is used. */
  document: z.unknown().optional(),
});

export const preflightResponseSchema = z.object({
  issues: z.array(preflightIssueSchema),
  summary: z.object({
    critical: z.number().int(),
    warning: z.number().int(),
    info: z.number().int(),
    total: z.number().int(),
  }),
  gate: z.object({
    allowed: z.boolean(),
    requiresConfirmation: z.boolean(),
    blockers: z.array(z.string()),
    warnings: z.array(z.string()),
  }),
});

export const shareLinkCreateSchema = z.object({
  expiresInDays: z.number().int().min(1).max(90).optional(),
});

export const shareLinkSchema = z.object({
  id: z.string(),
  tokenPrefix: z.string(),
  createdAt: z.string(),
  expiresAt: z.string(),
  revokedAt: z.string().nullable(),
  viewCount: z.number().int(),
  lastViewedAt: z.string().nullable(),
  url: z.string().optional(),
  token: z.string().optional(),
});

export const shareLinksResponseSchema = z.object({
  items: z.array(shareLinkSchema),
  enabled: z.boolean(),
});

export const shareRevokeResponseSchema = z.object({
  revoked: z.literal(true),
});

export const publicShareResponseSchema = z.object({
  title: z.string(),
  expiresAt: z.string(),
  document: z.record(z.string(), z.unknown()),
  photos: z.array(
    z.object({
      id: z.string(),
      url: z.string(),
      width: z.number().int().nullable(),
      height: z.number().int().nullable(),
    }),
  ),
});

export const productEventNameSchema = z.enum([
  "layout_rating",
  "preview_opened",
  "preflight_shown",
  "preflight_fixed",
  "adjustment_used",
  "share_link_created",
  "size_changed",
]);

export const productEventBodySchema = z.object({
  name: productEventNameSchema,
  properties: z
    .object({
      rating: z.enum(["useful", "not_useful"]).optional(),
      presetId: z.string().max(60).optional(),
      scope: z.enum(["photo", "page", "all"]).optional(),
      severity: z.enum(["critical", "warning", "info"]).optional(),
      issueCode: z.string().max(80).optional(),
      fixed: z.boolean().optional(),
      pageCount: z.number().int().min(1).max(500).optional(),
      durationMs: z.number().int().min(0).max(86_400_000).optional(),
      fromSize: z.string().max(80).optional(),
      toSize: z.string().max(80).optional(),
      mode: z.enum(["template-variant", "geometric"]).optional(),
      tier: z.string().max(40).nullable().optional(),
      flaggedPages: z.number().int().min(0).max(500).optional(),
      revision: z.number().int().min(0).optional(),
    })
    .strict()
    .default({}),
});

export const productEventResponseSchema = z.object({
  accepted: z.literal(true),
});

export const deleteEventsResponseSchema = z.object({
  deleted: z.number().int().min(0),
});

export const projectsResponseSchema = z.object({
  items: z.array(projectSummarySchema),
});

export const projectConfigResponseSchema = z.object({
  rules: z.record(z.string(), z.unknown()),
  features: z.record(z.string(), z.boolean()),
  availability: z.record(z.string(), z.boolean()).optional(),
});

export const uploadInitSchema = z.object({
  filename: z.string().min(1).max(255),
  mimeType: z.string().min(1).max(100),
  sizeBytes: z
    .number()
    .int()
    .positive()
    .max(50 * 1024 * 1024),
});

export const uploadPartSchema = z.object({
  partNumber: z.number().int().min(1).max(10_000),
  url: z.string().url(),
  sizeBytes: z.number().int().positive(),
});

export const uploadInitResponseSchema = z.object({
  uploadId: z.string(),
  photoId: z.string(),
  key: z.string(),
  partSizeBytes: z.number().int(),
  totalParts: z.number().int(),
  expiresAt: z.string(),
  parts: z.array(uploadPartSchema),
});

export const uploadSessionListSchema = z.object({
  items: z.array(
    z.object({
      uploadId: z.string(),
      photoId: z.string(),
      filename: z.string(),
      sizeBytes: z.number().int(),
      partSizeBytes: z.number().int(),
      totalParts: z.number().int(),
      expiresAt: z.string(),
      uploadedParts: z.array(z.number().int()),
    }),
  ),
});

export const signPartsRequestSchema = z.object({
  partNumbers: z.array(z.number().int().min(1).max(10_000)).min(1).max(10_000),
});

export const signPartsResponseSchema = z.object({
  parts: z.array(uploadPartSchema),
  uploadedParts: z.array(z.number().int()),
});

export const completeUploadSchema = z.object({
  parts: z
    .array(
      z.object({
        partNumber: z.number().int().min(1).max(10_000),
        etag: z.string().min(1).max(200),
      }),
    )
    .max(10_000),
});

export const uploadCompleteResponseSchema = z.object({
  photo: photoSummarySchema,
});

export const photosResponseSchema = z.object({
  items: z.array(photoSummarySchema),
});

export const retryPhotoResponseSchema = z.object({
  photo: photoSummarySchema,
});

export const deleteResponseSchema = z.object({
  deleted: z.literal(true),
  cleanup: z.enum(["queued", "completed"]),
});

export type Problem = z.infer<typeof problemSchema>;
export type CatalogTemplatesQuery = z.infer<typeof catalogTemplatesQuerySchema>;
export type ProductConfigInput = z.infer<typeof productConfigSchema>;
