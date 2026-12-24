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
  code: z.string().optional(),
  currentRevision: z.number().int().optional(),
  priceListVersionId: z.string().optional(),
  priceListVersion: z.number().int().optional(),
  quote: z.unknown().optional(),
  currency: z.string().optional(),
  blockers: z.array(z.unknown()).optional(),
  warnings: z.array(z.unknown()).optional(),
  summary: z.unknown().optional(),
  issues: z.array(z.unknown()).optional(),
  refundableMinor: z.number().int().optional(),
  paymentSummary: z.unknown().optional(),
  projectId: z.string().optional(),
  retryAfterSeconds: z.number().int().optional(),
});

export const problemResponses = {
  400: problemSchema,
  401: problemSchema,
  403: problemSchema,
  404: problemSchema,
  409: problemSchema,
  422: problemSchema,
  423: problemSchema,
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

export const orderStatusValuesSchema = z.enum([
  "awaiting_payment",
  "payment_received",
  "in_progress",
  "ready",
  "completed",
  "cancelled",
]);
export const productionStageSchema = z.enum(["Design check", "Printing", "Binding", "Finishing"]);
export const orderPaymentSummarySchema = z.object({
  totalMinor: z.number().int(),
  depositMinor: z.number().int(),
  balanceMinor: z.number().int(),
  paidMinor: z.number().int(),
  refundedMinor: z.number().int(),
  netPaidMinor: z.number().int(),
  amountDueNowMinor: z.number().int(),
  paymentState: z.enum(["unpaid", "partially_paid", "paid"]),
  canStartProduction: z.boolean(),
});
export const orderEventSchema = z.object({
  id: z.string(),
  fromStatus: orderStatusValuesSchema.nullable(),
  toStatus: orderStatusValuesSchema,
  actorType: z.enum(["customer", "admin", "system"]),
  note: z.string().nullable(),
  customerMessage: z.string().nullable(),
  productionStage: z.string().nullable(),
  createdAt: z.string(),
});
export const orderStatusMetaSchema = z.object({
  allowedTransitions: z.array(orderStatusValuesSchema),
  canMoveToInProgress: z.boolean(),
});
export const orderSummarySchema = z.object({
  id: z.string(),
  code: z.string(),
  projectId: z.string().nullable(),
  projectTitle: z.string(),
  thumbnailUrl: z.string().nullable(),
  status: orderStatusValuesSchema,
  productionStage: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  currency: z.string(),
  totalMinor: z.number().int(),
  copies: z.number().int(),
  paymentSummary: orderPaymentSummarySchema,
});
export const orderSelectionSchema = z.object({
  paperKey: z.string(),
  bindingVariantKey: z.string(),
  coverVariantKey: z.string(),
  premiumBoard: z.boolean(),
  extras: z.array(z.string()),
  copies: z.number().int(),
});
export const orderCheckoutSelectionsSchema = z
  .object({
    paperKey: z.string().min(1).max(64),
    bindingVariantKey: z.string().min(1).max(64),
    coverVariantKey: z.string().min(1).max(64),
    premiumBoard: z.boolean().default(false),
    extras: z.array(z.string().min(1).max(64)).max(50).default([]),
    copies: z.number().int().min(1).max(20).default(1),
  })
  .strict();
export const quoteLineSchema = z.object({
  code: z.enum(["paper", "binding", "cover", "premium_board", "extra"]),
  key: z.string(),
  label: z.string(),
  quantity: z.number().int(),
  unitMinor: z.number().int(),
  amountMinor: z.number().int(),
  basis: z.string(),
});
export const orderContactInputSchema = z
  .object({
    fullName: z.string().trim().min(2).max(120),
    phone: z.string().trim().min(6).max(40),
    email: z.string().trim().email().max(254).optional().or(z.literal("")),
    note: z.string().max(1000).optional().default(""),
    deliveryPreference: z.enum(["pickup", "delivery"]),
  })
  .strict();
export const createOrderSchema = z
  .object({
    projectId: z.string().uuid(),
    documentRevision: z.number().int().min(1),
    expectedPriceListVersionId: z.string().uuid(),
    expectedTotalMinor: z.number().int().min(0),
    selections: orderCheckoutSelectionsSchema,
    acknowledgedWarningIds: z.array(z.string().min(1).max(300)).max(100).default([]),
    contact: orderContactInputSchema,
    privacyConsent: z
      .object({
        textVersion: z.string().min(1).max(120),
        privacyVersion: z.string().min(1).max(120),
      })
      .strict(),
  })
  .strict();
export const cancelOrderSchema = z.object({ reason: z.string().max(500).optional() }).strict();
export const paymentReportSchema = z
  .object({
    bankName: z.string().trim().min(1).max(120),
    reference: z.string().trim().min(2).max(200),
    phone: z.string().trim().min(6).max(40).optional(),
  })
  .strict();
export const trackOrderSchema = z
  .object({ code: z.string().trim().min(4).max(80), phone: z.string().trim().min(6).max(40) })
  .strict();
export const adminOrderListQuerySchema = z.object({
  status: orderStatusValuesSchema.optional(),
  paymentState: z.enum(["unpaid", "partially_paid", "paid"]).optional(),
  q: z.string().trim().max(100).optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  binding: z.string().max(60).optional(),
  size: z.string().max(60).optional(),
  reportedPayment: z.enum(["true", "false"]).optional(),
  sort: z.enum(["newest", "oldest", "total_desc", "total_asc", "updated"]).default("newest"),
  cursor: z.string().max(500).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export const adminStatusUpdateSchema = z
  .object({
    status: orderStatusValuesSchema,
    revision: z.number().int().min(1),
    reason: z.string().max(500).optional(),
    note: z.string().max(1000).optional(),
    customerMessage: z.string().max(500).optional(),
    productionStage: productionStageSchema.nullable().optional(),
    reopen: z.boolean().default(false),
  })
  .strict();
export const adminPaymentSchema = z
  .object({
    amountMinor: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
    bankAccountId: z.string().uuid().optional(),
    bankName: z.string().trim().min(1).max(120).optional(),
    reference: z.string().trim().max(200).optional(),
    transactionId: z.string().trim().max(200).optional(),
    receivedAt: z.string().datetime().optional(),
    note: z.string().max(1000).optional(),
  })
  .strict();
export const adminVoidSchema = z.object({ reason: z.string().trim().min(2).max(500) }).strict();
export const adminRefundSchema = z
  .object({
    amountMinor: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
    method: z.string().trim().min(1).max(120),
    reference: z.string().trim().max(200).optional(),
    note: z.string().max(1000).optional(),
  })
  .strict();
export const bankAccountPublicSchema = z.object({
  id: z.string(),
  bankName: z.string(),
  accountName: z.string(),
  accountNumber: z.string(),
  branch: z.string(),
  instructions: z.string(),
  active: z.boolean(),
  sortOrder: z.number().int(),
});
export const orderPublicPreviewSchema = z.object({
  document: z.record(z.string(), z.unknown()),
  revision: z.number().int(),
  photos: z.array(z.object({ id: z.string(), url: z.string() })),
});
export const orderTimelineItemSchema = z.object({
  id: z.string(),
  status: orderStatusValuesSchema,
  createdAt: z.string(),
  message: z.string().nullable(),
  productionStage: z.string().nullable(),
});
export const orderDetailSchema = orderSummarySchema.extend({
  revision: z.number().int(),
  priceListVersionId: z.string().nullable(),
  priceListVersion: z.number().int(),
  depositPercent: z.number().int(),
  balancePercent: z.number().int(),
  subtotalMinor: z.number().int(),
  roundingMinor: z.number().int(),
  depositMinor: z.number().int(),
  balanceMinor: z.number().int(),
  quoteLines: z.array(quoteLineSchema),
  selections: orderSelectionSchema,
  acknowledgedWarnings: z.array(
    z.object({ id: z.string(), code: z.string(), message: z.string() }),
  ),
  contact: z.object({
    fullName: z.string(),
    phone: z.string(),
    email: z.string().nullable(),
    note: z.string(),
    deliveryPreference: z.enum(["pickup", "delivery"]),
  }),
  timeline: z.array(orderTimelineItemSchema),
  bankAccounts: z.array(bankAccountPublicSchema),
  pendingPaymentReport: z.boolean(),
  preview: orderPublicPreviewSchema.nullable(),
});
export const adminOrderDetailSchema = orderDetailSchema.extend({
  payments: z.array(
    z.object({
      id: z.string(),
      kind: z.enum(["payment", "refund"]),
      amountMinor: z.number().int(),
      bankName: z.string().nullable(),
      bankAccountId: z.string().nullable(),
      reference: z.string().nullable(),
      transactionId: z.string().nullable(),
      receivedAt: z.string(),
      note: z.string(),
      recordedBy: z.string().nullable(),
      voidedAt: z.string().nullable(),
      voidReason: z.string().nullable(),
      createdAt: z.string(),
    }),
  ),
  paymentReports: z.array(
    z.object({
      id: z.string(),
      bankName: z.string(),
      reference: z.string(),
      status: z.string(),
      createdAt: z.string(),
    }),
  ),
  events: z.array(orderEventSchema),
  statusMeta: orderStatusMetaSchema,
  snapshotMeta: z
    .object({ photoCount: z.number().int(), createdAt: z.string() })
    .nullable()
    .optional(),
  audit: z.array(z.object({ id: z.string(), action: z.string(), createdAt: z.string() })),
  internalNotes: z
    .array(
      z.object({
        id: z.string(),
        body: z.string(),
        authorUserId: z.string().nullable(),
        createdAt: z.string(),
      }),
    )
    .optional(),
  productionCopy: z.record(z.string(), z.unknown()).nullable().optional(),
  renderOutputs: z.array(z.record(z.string(), z.unknown())).optional(),
  erasure: z.object({ erased: z.boolean(), erasedAt: z.string().nullable() }).optional(),
  item: z.record(z.string(), z.unknown()).optional(),
  consent: z
    .object({
      textVersion: z.string(),
      privacyPageVersion: z.string(),
      consentText: z.string(),
      shownAt: z.string(),
      recordedAt: z.string(),
      userAgentSummary: z.string(),
      ipHash: z.string().nullable(),
    })
    .nullable(),
});
export const orderListResponseSchema = z.object({ items: z.array(orderSummarySchema) });
export const orderDetailResponseSchema = z.object({ order: orderDetailSchema });
export const adminOrderListResponseSchema = z.object({
  items: z.array(z.union([orderSummarySchema, z.record(z.string(), z.unknown())])),
  nextCursor: z.string().nullable().optional(),
  total: z.number().int().optional(),
  counts: z.record(z.string(), z.number()).optional(),
});
export const adminOrderDetailResponseSchema = z.object({
  order: z.union([adminOrderDetailSchema, z.record(z.string(), z.unknown())]),
});
export const orderConfigResponseSchema = z.object({
  defaultPhoneCountry: z.string(),
  maxCopies: z.number().int(),
  orderPrefix: z.string(),
  consent: z.object({
    textVersion: z.string(),
    privacyPageVersion: z.string(),
    consentText: z.string(),
    privacyUrl: z.string(),
  }),
  lastContact: z
    .object({
      fullName: z.string(),
      phone: z.string(),
      email: z.string().nullable(),
      deliveryPreference: z.enum(["pickup", "delivery"]),
    })
    .nullable()
    .default(null),
});
export const orderPaymentResultSchema = z.object({
  paymentId: z.string(),
  summary: orderPaymentSummarySchema,
  suggestsMarkPaymentReceived: z.boolean(),
});
export const trackOrderResponseSchema = z.object({
  order: z.object({
    code: z.string(),
    status: orderStatusValuesSchema,
    productionStage: z.string().nullable(),
    firstNameInitial: z.string(),
    createdAt: z.string(),
    currency: z.string(),
    totalMinor: z.number().int(),
    paymentSummary: orderPaymentSummarySchema,
    timeline: z.array(orderTimelineItemSchema),
    bankAccounts: z.array(bankAccountPublicSchema),
    pendingPaymentReport: z.boolean(),
  }),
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
  orderLocked: z.boolean().default(false),
  orderCode: z.string().nullable().default(null),
  duplicateState: z.enum(["ready", "duplicating", "failed"]).default("ready"),
  duplicateProgress: z.number().int().default(0),
  duplicateTotal: z.number().int().default(0),
  duplicateError: z.string().nullable().default(null),
  duplicateSourceProjectId: z.string().nullable().default(null),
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
