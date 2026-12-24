import type { PriceList } from "@photobook/pricing";
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  char,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";

const id = () =>
  uuid("id")
    .primaryKey()
    .default(sql`luma_uuidv7()`);

const createdAt = () => timestamp("created_at", { withTimezone: true }).defaultNow().notNull();

const updatedAt = () => timestamp("updated_at", { withTimezone: true }).defaultNow().notNull();

export const userRoleEnum = pgEnum("user_role", ["customer", "designer", "admin"]);

export const catalogGroupKindEnum = pgEnum("catalog_group_kind", ["group", "subgroup"]);

export const templateStatusEnum = pgEnum("template_status", [
  "draft",
  "published",
  "unpublished",
  "archived",
]);

export const templateVersionStatusEnum = pgEnum("template_version_status", [
  "draft",
  "published",
  "archived",
]);

export const templateAssetKindEnum = pgEnum("template_asset_kind", [
  "sticker",
  "background",
  "sample_photo",
  "logo",
  "font",
  "cover_image",
]);

export const templateAssetProcessingStateEnum = pgEnum("template_asset_processing_state", [
  "uploading",
  "processing",
  "ready",
  "failed",
]);

export const templateAssetUploadStateEnum = pgEnum("template_asset_upload_state", [
  "initiated",
  "uploading",
  "completed",
  "aborted",
  "expired",
]);

export const projectStatusEnum = pgEnum("project_status", ["draft", "archived"]);

export const fileStatusEnum = pgEnum("file_status", ["pending", "ready", "failed"]);

export const photoStateEnum = pgEnum("photo_state", [
  "uploading",
  "processing",
  "ready",
  "warning",
  "failed",
]);

export const uploadSessionStateEnum = pgEnum("upload_session_state", [
  "initiated",
  "uploading",
  "completed",
  "aborted",
  "expired",
]);

export const users = pgTable(
  "users",
  {
    id: id(),
    name: text("name"),
    email: text("email").notNull(),
    emailVerified: timestamp("email_verified", { withTimezone: true }),
    image: text("image"),
    role: userRoleEnum("role").default("customer").notNull(),
    twoFactorEnabled: boolean("two_factor_enabled").default(false).notNull(),
    // AES-256-GCM ciphertext. The plaintext TOTP secret never leaves the auth package.
    twoFactorSecret: text("two_factor_secret"),
    lastSignInAt: timestamp("last_sign_in_at", { withTimezone: true }),
    disabledAt: timestamp("disabled_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [uniqueIndex("users_email_unique").on(table.email)],
);

export const accounts = pgTable(
  "accounts",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    provider: text("provider").notNull(),
    providerAccountId: text("provider_account_id").notNull(),
    refresh_token: text("refresh_token"),
    access_token: text("access_token"),
    expires_at: integer("expires_at"),
    token_type: text("token_type"),
    scope: text("scope"),
    id_token: text("id_token"),
    session_state: text("session_state"),
  },
  (table) => [
    uniqueIndex("accounts_provider_account_unique").on(table.provider, table.providerAccountId),
    index("accounts_user_id_idx").on(table.userId),
  ],
);

export const sessions = pgTable(
  "sessions",
  {
    sessionToken: text("session_token").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expires: timestamp("expires", { withTimezone: true }).notNull(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).defaultNow().notNull(),
    twoFactorVerifiedAt: timestamp("two_factor_verified_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("sessions_user_id_idx").on(table.userId)],
);

export const verificationTokens = pgTable(
  "verification_tokens",
  {
    identifier: text("identifier").notNull(),
    token: text("token").notNull(),
    expires: timestamp("expires", { withTimezone: true }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.identifier, table.token] })],
);

export const twoFactorRecoveryCodes = pgTable(
  "two_factor_recovery_codes",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    codeHash: text("code_hash").notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("two_factor_recovery_codes_hash_unique").on(table.userId, table.codeHash),
    index("two_factor_recovery_codes_user_id_idx").on(table.userId),
  ],
);

export const adminSetupTokens = pgTable(
  "admin_setup_tokens",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("admin_setup_tokens_token_hash_unique").on(table.tokenHash),
    index("admin_setup_tokens_user_id_idx").on(table.userId),
    index("admin_setup_tokens_expires_at_idx").on(table.expiresAt),
  ],
);

export const adminInvitations = pgTable(
  "admin_invitations",
  {
    id: id(),
    email: text("email").notNull(),
    role: userRoleEnum("role").notNull(),
    tokenHash: text("token_hash").notNull(),
    invitedBy: uuid("invited_by").references(() => users.id, { onDelete: "set null" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    acceptedBy: uuid("accepted_by").references(() => users.id, { onDelete: "set null" }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("admin_invitations_token_hash_unique").on(table.tokenHash),
    index("admin_invitations_email_idx").on(table.email),
    index("admin_invitations_expires_at_idx").on(table.expiresAt),
  ],
);

export const authAttempts = pgTable(
  "auth_attempts",
  {
    identifier: text("identifier").primaryKey(),
    failureCount: integer("failure_count").default(0).notNull(),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
    lastFailureAt: timestamp("last_failure_at", { withTimezone: true }),
    updatedAt: updatedAt(),
  },
  (table) => [index("auth_attempts_locked_until_idx").on(table.lockedUntil)],
);

export const guestSessions = pgTable(
  "guest_sessions",
  {
    id: id(),
    tokenHash: text("token_hash").notNull(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).defaultNow().notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("guest_sessions_token_hash_unique").on(table.tokenHash),
    index("guest_sessions_user_id_idx").on(table.userId),
    index("guest_sessions_expires_at_idx").on(table.expiresAt),
  ],
);

export const catalogGroups = pgTable(
  "catalog_groups",
  {
    id: id(),
    key: text("key").notNull(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    kind: catalogGroupKindEnum("kind").default("group").notNull(),
    parentId: uuid("parent_id").references((): AnyPgColumn => catalogGroups.id, {
      onDelete: "set null",
    }),
    sortOrder: integer("sort_order").default(0).notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("catalog_groups_key_unique").on(table.key),
    uniqueIndex("catalog_groups_slug_unique").on(table.slug),
    index("catalog_groups_parent_id_idx").on(table.parentId),
  ],
);

export const series = pgTable(
  "series",
  {
    id: id(),
    key: text("key").notNull(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    sortOrder: integer("sort_order").default(0).notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    heroImageUrl: text("hero_image_url"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("series_key_unique").on(table.key),
    uniqueIndex("series_slug_unique").on(table.slug),
  ],
);

export const themes = pgTable(
  "themes",
  {
    id: id(),
    key: text("key").notNull(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    palette: jsonb("palette").$type<Record<string, unknown>>().default({}).notNull(),
    fontPairing: jsonb("font_pairing").$type<Record<string, unknown>>().default({}).notNull(),
    backgroundSet: jsonb("background_set").$type<unknown[]>().default([]).notNull(),
    stickerSet: jsonb("sticker_set").$type<unknown[]>().default([]).notNull(),
    defaultLook: jsonb("default_look").$type<Record<string, unknown>>().default({}).notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("themes_key_unique").on(table.key),
    uniqueIndex("themes_slug_unique").on(table.slug),
  ],
);

export const templates = pgTable(
  "templates",
  {
    id: id(),
    key: text("key").notNull(),
    slug: text("slug").notNull(),
    seriesId: uuid("series_id")
      .notNull()
      .references(() => series.id, { onDelete: "restrict" }),
    themeId: uuid("theme_id").references(() => themes.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    description: text("description"),
    coverImageUrl: text("cover_image_url").notNull(),
    coverAssetId: uuid("cover_asset_id").references((): AnyPgColumn => templateAssets.id, {
      onDelete: "set null",
    }),
    coverAlt: text("cover_alt"),
    coverFocusX: integer("cover_focus_x").default(50).notNull(),
    coverFocusY: integer("cover_focus_y").default(50).notNull(),
    galleryAssets: jsonb("gallery_assets").$type<unknown[]>().default([]).notNull(),
    priceFromMinor: integer("price_from_minor").notNull(),
    currency: char("currency", { length: 3 }).default("ETB").notNull(),
    status: templateStatusEnum("status").default("published").notNull(),
    isCustom: boolean("is_custom").default(false).notNull(),
    sortOrder: integer("sort_order").default(0).notNull(),
    tags: jsonb("tags").$type<unknown[]>().default([]).notNull(),
    gallery: jsonb("gallery").$type<unknown[]>().default([]).notNull(),
    availableSizes: jsonb("available_sizes").$type<unknown[]>().default([]).notNull(),
    availableBindings: jsonb("available_bindings").$type<unknown[]>().default([]).notNull(),
    /** Offer auto-adapted size variants in the storefront; off by default. */
    offerAutoAdaptedSizes: boolean("offer_auto_adapted_sizes").default(false).notNull(),
    minPages: integer("min_pages").default(4).notNull(),
    maxPages: integer("max_pages").default(400).notNull(),
    featured: boolean("featured").default(false).notNull(),
    translationKey: text("translation_key"),
    assetIds: jsonb("asset_ids").$type<unknown[]>().default([]).notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("templates_key_unique").on(table.key),
    uniqueIndex("templates_slug_unique").on(table.slug),
    index("templates_series_id_idx").on(table.seriesId),
    index("templates_status_sort_idx").on(table.status, table.sortOrder),
    check("templates_price_nonnegative", sql`${table.priceFromMinor} >= 0`),
    check(
      "templates_page_range",
      sql`${table.minPages} >= 4 AND ${table.maxPages} >= ${table.minPages} AND ${table.maxPages} <= 400`,
    ),
  ],
);

export const templateGroups = pgTable(
  "template_groups",
  {
    templateId: uuid("template_id")
      .notNull()
      .references(() => templates.id, { onDelete: "cascade" }),
    groupId: uuid("group_id")
      .notNull()
      .references(() => catalogGroups.id, { onDelete: "cascade" }),
    isPrimary: boolean("is_primary").default(false).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.templateId, table.groupId] }),
    index("template_groups_group_id_idx").on(table.groupId),
  ],
);

export const templateVersions = pgTable(
  "template_versions",
  {
    id: id(),
    templateId: uuid("template_id")
      .notNull()
      .references(() => templates.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    status: templateVersionStatusEnum("status").default("draft").notNull(),
    document: jsonb("document").$type<Record<string, unknown>>().notNull(),
    /** Base catalog size key whose document is stored in `document`. */
    baseSizeId: text("base_size_id").default("20x20").notNull(),
    /** Map of sizeKey -> validated TemplateSizeVariant (document + page metadata). */
    variants: jsonb("variants").$type<Record<string, unknown>>().default({}).notNull(),
    changeSummary: text("change_summary"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    publishedBy: uuid("published_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    previewAssets: jsonb("preview_assets").$type<unknown[]>().default([]).notNull(),
  },
  (table) => [
    uniqueIndex("template_versions_template_version_unique").on(table.templateId, table.version),
    uniqueIndex("template_versions_one_draft")
      .on(table.templateId)
      .where(sql`${table.status} = 'draft'`),
    uniqueIndex("template_versions_one_published")
      .on(table.templateId)
      .where(sql`${table.status} = 'published'`),
    index("template_versions_template_status_idx").on(table.templateId, table.status),
    check("template_versions_version_positive", sql`${table.version} > 0`),
  ],
);

export const templateAssets = pgTable(
  "template_assets",
  {
    id: id(),
    name: text("name").notNull(),
    kind: templateAssetKindEnum("kind").notNull(),
    url: text("url").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number" }).default(0).notNull(),
    widthPx: integer("width_px"),
    heightPx: integer("height_px"),
    licence: text("licence").notNull(),
    licenceUrl: text("licence_url"),
    attribution: text("attribution"),
    tags: jsonb("tags").$type<unknown[]>().default([]).notNull(),
    publicUse: boolean("public_use").default(true).notNull(),
    sanitised: boolean("sanitised").default(false).notNull(),
    source: text("source"),
    originalFilename: text("original_filename"),
    storageBucket: text("storage_bucket"),
    storageKey: text("storage_key"),
    detectedMimeType: text("detected_mime_type"),
    checksumSha256: text("checksum_sha256"),
    processingState: templateAssetProcessingStateEnum("processing_state")
      .default("ready")
      .notNull(),
    currentVersion: integer("current_version").default(1).notNull(),
    failureReason: text("failure_reason"),
    dpi: jsonb("dpi").$type<Record<string, unknown>>().default({}).notNull(),
    warnings: jsonb("warnings").$type<unknown[]>().default([]).notNull(),
    derivatives: jsonb("derivatives").$type<Record<string, unknown>>().default({}).notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}).notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index("template_assets_kind_active_idx").on(table.kind, table.isActive),
    index("template_assets_created_at_idx").on(table.createdAt),
    index("template_assets_processing_state_idx").on(table.processingState),
    check("template_assets_size_nonnegative", sql`${table.sizeBytes} >= 0`),
    check(
      "template_assets_dimensions_positive",
      sql`(${table.widthPx} IS NULL OR ${table.widthPx} > 0) AND (${table.heightPx} IS NULL OR ${table.heightPx} > 0)`,
    ),
    check("template_assets_licence_present", sql`length(btrim(${table.licence})) > 0`),
    check("template_assets_version_positive", sql`${table.currentVersion} > 0`),
  ],
);

export const templateAssetVersions = pgTable(
  "template_asset_versions",
  {
    id: id(),
    assetId: uuid("asset_id")
      .notNull()
      .references(() => templateAssets.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    originalFilename: text("original_filename").notNull(),
    bucket: text("bucket").notNull(),
    objectKey: text("object_key").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number" }).default(0).notNull(),
    widthPx: integer("width_px"),
    heightPx: integer("height_px"),
    checksumSha256: text("checksum_sha256"),
    derivatives: jsonb("derivatives").$type<Record<string, unknown>>().default({}).notNull(),
    warnings: jsonb("warnings").$type<unknown[]>().default([]).notNull(),
    dpi: jsonb("dpi").$type<Record<string, unknown>>().default({}).notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}).notNull(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("template_asset_versions_asset_version_unique").on(table.assetId, table.version),
    index("template_asset_versions_asset_created_idx").on(table.assetId, table.createdAt),
    check("template_asset_versions_version_positive", sql`${table.version} > 0`),
  ],
);

export const templateAssetUploads = pgTable(
  "template_asset_uploads",
  {
    id: id(),
    assetId: uuid("asset_id")
      .notNull()
      .references(() => templateAssets.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    s3UploadId: text("s3_upload_id").notNull(),
    bucket: text("bucket").notNull(),
    objectKey: text("object_key").notNull(),
    partSizeBytes: bigint("part_size_bytes", { mode: "number" }).notNull(),
    totalParts: integer("total_parts").notNull(),
    declaredSizeBytes: bigint("declared_size_bytes", { mode: "number" }).notNull(),
    declaredMimeType: text("declared_mime_type").notNull(),
    state: templateAssetUploadStateEnum("state").default("initiated").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index("template_asset_uploads_asset_idx").on(table.assetId),
    index("template_asset_uploads_state_expires_idx").on(table.state, table.expiresAt),
    check("template_asset_uploads_version_positive", sql`${table.version} > 0`),
    check("template_asset_uploads_parts_positive", sql`${table.totalParts} > 0`),
  ],
);

export const printSizes = pgTable("print_sizes", {
  id: uuid("id")
    .primaryKey()
    .default(sql`luma_uuidv7()`),
  key: text("key").notNull().unique(),
  label: text("label").notNull(),
  displayName: text("display_name").notNull(),
  trimWidthMm: doublePrecision("trim_width_mm").notNull(),
  trimHeightMm: doublePrecision("trim_height_mm").notNull(),
  orientation: text("orientation").notNull(),
  aspectClass: text("aspect_class").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  marketingLabel: text("marketing_label").notNull().default(""),
  enabled: boolean("enabled").notNull().default(true),
  bleedMm: doublePrecision("bleed_mm").notNull().default(3),
  safeMm: doublePrecision("safe_mm").notNull().default(5),
  gutterMm: doublePrecision("gutter_mm").notNull().default(10),
  gutterSafeMm: jsonb("gutter_safe_mm").$type<Record<string, number>>().notNull().default({}),
  allowedBindings: jsonb("allowed_bindings").$type<string[]>().notNull().default([]),
  bindingLimits: jsonb("binding_limits").$type<Record<string, unknown>>().notNull().default({}),
  spineWidthMmByBinding: jsonb("spine_width_mm_by_binding")
    .$type<Record<string, number>>()
    .notNull()
    .default({}),
  coverTurnInMm: doublePrecision("cover_turn_in_mm").notNull().default(18),
  boardOverhangMm: doublePrecision("board_overhang_mm").notNull().default(18),
  priceFactor: doublePrecision("price_factor").notNull().default(1),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const printEquipment = pgTable("print_equipment", {
  id: uuid("id")
    .primaryKey()
    .default(sql`luma_uuidv7()`),
  key: text("key").notNull().unique(),
  name: text("name").notNull(),
  kind: text("kind").notNull(),
  status: text("status").notNull().default("planned"),
  maxWidthMm: doublePrecision("max_width_mm"),
  maxHeightMm: doublePrecision("max_height_mm"),
  minWidthMm: doublePrecision("min_width_mm"),
  minHeightMm: doublePrecision("min_height_mm"),
  marginMm: doublePrecision("margin_mm").notNull().default(0),
  borderless: boolean("borderless").notNull().default(false),
  rotationAllowed: boolean("rotation_allowed").notNull().default(true),
  duplex: boolean("duplex").notNull().default(false),
  paperMinGsm: doublePrecision("paper_min_gsm"),
  paperMaxGsm: doublePrecision("paper_max_gsm"),
  notes: text("notes").notNull().default(""),
  costFactor: doublePrecision("cost_factor").notNull().default(1),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const printCombinations = pgTable(
  "print_combinations",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`luma_uuidv7()`),
    sizeKey: text("size_key").notNull(),
    bindingKey: text("binding_key").notNull(),
    coverKey: text("cover_key").notNull(),
    enabled: boolean("enabled").notNull().default(false),
    updatedBy: uuid("updated_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("print_combinations_unique").on(table.sizeKey, table.bindingKey, table.coverKey),
  ],
);

export const siteSettings = pgTable("site_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<unknown>().notNull(),
  description: text("description"),
  updatedAt: updatedAt(),
});

export const projects = pgTable(
  "projects",
  {
    id: id(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    guestSessionId: uuid("guest_session_id").references(() => guestSessions.id, {
      onDelete: "set null",
    }),
    templateId: uuid("template_id").references(() => templates.id, { onDelete: "set null" }),
    templateVersionId: uuid("template_version_id").references(() => templateVersions.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    status: projectStatusEnum("status").default("draft").notNull(),
    productConfig: jsonb("product_config").$type<Record<string, unknown>>().default({}).notNull(),
    lastEditedAt: timestamp("last_edited_at", { withTimezone: true }).defaultNow().notNull(),
    staffLockUserId: uuid("staff_lock_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    staffLockAt: timestamp("staff_lock_at", { withTimezone: true }),
    autoFill: boolean("auto_fill").default(true).notNull(),
    orderLockId: uuid("order_lock_id"),
    duplicateState: text("duplicate_state").default("ready").notNull(),
    duplicateProgress: integer("duplicate_progress").default(0).notNull(),
    duplicateTotal: integer("duplicate_total").default(0).notNull(),
    duplicateError: text("duplicate_error"),
    duplicateSourceProjectId: uuid("duplicate_source_project_id").references(
      (): AnyPgColumn => projects.id,
      { onDelete: "set null" },
    ),
    duplicateStartedAt: timestamp("duplicate_started_at", { withTimezone: true }),
    duplicateFinishedAt: timestamp("duplicate_finished_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index("projects_user_id_idx").on(table.userId),
    index("projects_guest_session_id_idx").on(table.guestSessionId),
    index("projects_last_edited_at_idx").on(table.lastEditedAt),
    check(
      "projects_owner_check",
      sql`(${table.userId} IS NOT NULL) OR (${table.guestSessionId} IS NOT NULL)`,
    ),
  ],
);

export const projectProductConfigs = pgTable(
  "project_product_configs",
  {
    projectId: uuid("project_id")
      .primaryKey()
      .references(() => projects.id, { onDelete: "cascade" }),
    sizeKey: text("size_key").notNull(),
    bindingKey: text("binding_key").notNull(),
    coverKey: text("cover_key").notNull(),
    pageCount: integer("page_count").notNull(),
    sizeSnapshot: jsonb("size_snapshot").$type<Record<string, unknown>>().default({}).notNull(),
    productionSnapshot: jsonb("production_snapshot")
      .$type<Record<string, unknown>>()
      .default({})
      .notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    check("project_product_configs_page_count_check", sql`${table.pageCount} BETWEEN 4 AND 400`),
  ],
);

export const photos = pgTable(
  "photos",
  {
    id: id(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    originalBucket: text("original_bucket").notNull(),
    originalKey: text("original_key").notNull(),
    originalFilename: text("original_filename").notNull(),
    originalSizeBytes: bigint("original_size_bytes", { mode: "number" }).notNull(),
    declaredMimeType: text("declared_mime_type").notNull(),
    detectedMimeType: text("detected_mime_type"),
    state: photoStateEnum("state").default("uploading").notNull(),
    width: integer("width"),
    height: integer("height"),
    capturedAt: timestamp("captured_at", { withTimezone: true }),
    cameraMake: text("camera_make"),
    cameraModel: text("camera_model"),
    lens: text("lens"),
    exif: jsonb("exif").$type<Record<string, unknown>>().default({}).notNull(),
    perceptualHash: text("perceptual_hash"),
    blurScore: real("blur_score"),
    exposure: jsonb("exposure").$type<Record<string, unknown>>().default({}).notNull(),
    dominantColors: jsonb("dominant_colors").$type<unknown[]>().default([]).notNull(),
    dpi: jsonb("dpi").$type<Record<string, unknown>>().default({}).notNull(),
    warnings: jsonb("warnings")
      .$type<Array<{ code: string; message: string }>>()
      .default([])
      .notNull(),
    failureReason: text("failure_reason"),
    faceBoxes: jsonb("face_boxes").$type<unknown[] | null>(),
    processingStartedAt: timestamp("processing_started_at", { withTimezone: true }),
    processedAt: timestamp("processed_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("photos_original_key_unique").on(table.originalBucket, table.originalKey),
    index("photos_project_id_idx").on(table.projectId),
    index("photos_project_state_idx").on(table.projectId, table.state),
    index("photos_project_hash_idx").on(table.projectId, table.perceptualHash),
    index("photos_processing_started_idx").on(table.processingStartedAt),
    check("photos_size_nonnegative", sql`${table.originalSizeBytes} >= 0`),
    check(
      "photos_dimensions_positive",
      sql`(${table.width} IS NULL OR ${table.width} > 0) AND (${table.height} IS NULL OR ${table.height} > 0)`,
    ),
  ],
);

export const photoDerivatives = pgTable(
  "photo_derivatives",
  {
    id: id(),
    photoId: uuid("photo_id")
      .notNull()
      .references(() => photos.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    bucket: text("bucket").notNull(),
    objectKey: text("object_key").notNull(),
    mimeType: text("mime_type").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("photo_derivatives_photo_kind_unique").on(table.photoId, table.kind),
    index("photo_derivatives_photo_id_idx").on(table.photoId),
    check("photo_derivatives_kind_check", sql`${table.kind} IN ('thumb', 'preview', 'edit')`),
    check("photo_derivatives_size_nonnegative", sql`${table.sizeBytes} >= 0`),
  ],
);

export const documents = pgTable(
  "documents",
  {
    id: id(),
    projectId: uuid("project_id")
      .notNull()
      .unique()
      .references(() => projects.id, { onDelete: "cascade" }),
    revision: integer("revision").default(0).notNull(),
    document: jsonb("document").$type<Record<string, unknown>>().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index("documents_project_id_idx").on(table.projectId),
    check("documents_revision_nonnegative", sql`${table.revision} >= 0`),
  ],
);

export const documentVersions = pgTable(
  "document_versions",
  {
    id: id(),
    documentId: uuid("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    revision: integer("revision").notNull(),
    document: jsonb("document").$type<Record<string, unknown>>().notNull(),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    actorRole: text("actor_role"),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("document_versions_document_revision_unique").on(table.documentId, table.revision),
    index("document_versions_document_id_idx").on(table.documentId),
    check("document_versions_revision_positive", sql`${table.revision} > 0`),
  ],
);

export const projectActivity = pgTable(
  "project_activity",
  {
    id: id(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    actorRole: text("actor_role"),
    summary: text("summary").notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: createdAt(),
  },
  (table) => [index("project_activity_project_created_idx").on(table.projectId, table.createdAt)],
);

export const projectShareLinks = pgTable(
  "project_share_links",
  {
    id: id(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    tokenPrefix: text("token_prefix").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: createdAt(),
    lastViewedAt: timestamp("last_viewed_at", { withTimezone: true }),
    viewCount: integer("view_count").default(0).notNull(),
  },
  (table) => [
    index("project_share_links_project_id_idx").on(table.projectId),
    index("project_share_links_expires_at_idx").on(table.expiresAt),
    check("share_links_view_count_nonnegative", sql`${table.viewCount} >= 0`),
  ],
);

export const productEvents = pgTable(
  "product_events",
  {
    id: id(),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    properties: jsonb("properties").$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    index("product_events_project_id_created_at_idx").on(table.projectId, table.createdAt),
    index("product_events_created_at_idx").on(table.createdAt),
  ],
);

export const uploadSessions = pgTable(
  "upload_sessions",
  {
    id: id(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    photoId: uuid("photo_id")
      .notNull()
      .references(() => photos.id, { onDelete: "cascade" }),
    s3UploadId: text("s3_upload_id").notNull(),
    bucket: text("bucket").notNull(),
    objectKey: text("object_key").notNull(),
    partSizeBytes: integer("part_size_bytes").notNull(),
    totalParts: integer("total_parts").notNull(),
    declaredSizeBytes: bigint("declared_size_bytes", { mode: "number" }).notNull(),
    declaredMimeType: text("declared_mime_type").notNull(),
    state: uploadSessionStateEnum("state").default("initiated").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("upload_sessions_photo_unique").on(table.photoId),
    index("upload_sessions_project_id_idx").on(table.projectId),
    index("upload_sessions_state_expires_idx").on(table.state, table.expiresAt),
    check(
      "upload_sessions_parts_positive",
      sql`${table.partSizeBytes} > 0 AND ${table.totalParts} > 0`,
    ),
    check("upload_sessions_size_nonnegative", sql`${table.declaredSizeBytes} >= 0`),
  ],
);

export const featureFlags = pgTable("feature_flags", {
  key: text("key").primaryKey(),
  enabled: boolean("enabled").default(false).notNull(),
  description: text("description"),
  metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}).notNull(),
  updatedAt: updatedAt(),
});

export const files = pgTable(
  "files",
  {
    id: id(),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    guestSessionId: uuid("guest_session_id").references(() => guestSessions.id, {
      onDelete: "set null",
    }),
    bucket: text("bucket").notNull(),
    objectKey: text("object_key").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
    checksum: text("checksum"),
    status: fileStatusEnum("status").default("pending").notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("files_bucket_object_key_unique").on(table.bucket, table.objectKey),
    index("files_project_id_idx").on(table.projectId),
    check("files_size_nonnegative", sql`${table.sizeBytes} >= 0`),
  ],
);

export const idempotencyKeys = pgTable(
  "idempotency_keys",
  {
    id: id(),
    key: text("key").notNull(),
    scope: text("scope").notNull(),
    requestHash: text("request_hash").notNull(),
    responseStatus: integer("response_status"),
    responseBody: jsonb("response_body").$type<unknown>(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("idempotency_keys_key_scope_unique").on(table.key, table.scope),
    index("idempotency_keys_expires_at_idx").on(table.expiresAt),
  ],
);

export const priceLists = pgTable(
  "price_lists",
  {
    id: id(),
    key: text("key").notNull(),
    name: text("name").notNull(),
    activeVersionId: uuid("active_version_id").references((): AnyPgColumn => priceListVersions.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [uniqueIndex("price_lists_key_unique").on(table.key)],
);

export const priceListVersions = pgTable(
  "price_list_versions",
  {
    id: id(),
    priceListId: uuid("price_list_id")
      .notNull()
      .references(() => priceLists.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    status: text("status").default("draft").notNull(),
    document: jsonb("document").$type<PriceList>().notNull(),
    changeSummary: text("change_summary"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    publishedBy: uuid("published_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    publishedAt: timestamp("published_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("price_list_versions_list_version_unique").on(table.priceListId, table.version),
    uniqueIndex("price_list_versions_one_draft")
      .on(table.priceListId)
      .where(sql`${table.status} = 'draft'`),
    index("price_list_versions_list_status_idx").on(table.priceListId, table.status),
    check("price_list_versions_version_positive", sql`${table.version} > 0`),
    check("price_list_versions_status_valid", sql`${table.status} IN ('draft', 'published')`),
  ],
);

export const pricingBankAccounts = pgTable(
  "pricing_bank_accounts",
  {
    id: id(),
    bankName: text("bank_name").notNull(),
    accountName: text("account_name").notNull(),
    accountNumber: text("account_number").notNull(),
    branch: text("branch").default("").notNull(),
    instructions: text("instructions").default("").notNull(),
    active: boolean("active").default(true).notNull(),
    sortOrder: integer("sort_order").default(0).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("pricing_bank_accounts_sort_idx").on(table.sortOrder, table.createdAt)],
);

export const pricingDesignerGrants = pgTable(
  "pricing_designer_grants",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    canViewPrices: boolean("can_view_prices").default(true).notNull(),
    grantedBy: uuid("granted_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [uniqueIndex("pricing_designer_grants_user_unique").on(table.userId)],
);

export const orders = pgTable(
  "orders",
  {
    id: id(),
    code: text("code").notNull(),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "set null" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    guestSessionId: uuid("guest_session_id").references(() => guestSessions.id, {
      onDelete: "set null",
    }),
    status: text("status").default("awaiting_payment").notNull(),
    productionStage: text("production_stage"),
    revision: integer("revision").default(1).notNull(),
    currency: text("currency").notNull(),
    priceListVersionId: uuid("price_list_version_id").references(() => priceListVersions.id, {
      onDelete: "set null",
    }),
    priceListVersion: integer("price_list_version").notNull(),
    selections: jsonb("selections").$type<Record<string, unknown>>().notNull(),
    quote: jsonb("quote").$type<Record<string, unknown>>().notNull(),
    copies: integer("copies").default(1).notNull(),
    subtotalMinor: integer("subtotal_minor").notNull(),
    roundingMinor: integer("rounding_minor").default(0).notNull(),
    totalMinor: integer("total_minor").notNull(),
    depositMinor: integer("deposit_minor").notNull(),
    balanceMinor: integer("balance_minor").notNull(),
    depositPercent: integer("deposit_percent").notNull(),
    balancePercent: integer("balance_percent").notNull(),
    acknowledgedWarnings: jsonb("acknowledged_warnings")
      .$type<Array<{ id: string; code: string; message: string }>>()
      .default([])
      .notNull(),
    contactName: text("contact_name").notNull(),
    contactPhone: text("contact_phone").notNull(),
    contactEmail: text("contact_email"),
    contactNote: text("contact_note").default("").notNull(),
    deliveryPreference: text("delivery_preference").notNull(),
    projectTitle: text("project_title").notNull(),
    documentRevision: integer("document_revision").notNull(),
    idempotencyScope: text("idempotency_scope"),
    idempotencyKey: text("idempotency_key"),
    idempotencyHash: text("idempotency_hash"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("orders_code_unique").on(table.code),
    uniqueIndex("orders_code_lookup").on(sql`lower(${table.code})`),
    index("orders_user_id_created_idx").on(table.userId, table.createdAt),
    index("orders_guest_session_id_idx").on(table.guestSessionId),
    index("orders_project_id_idx").on(table.projectId),
    index("orders_status_idx").on(table.status),
    uniqueIndex("orders_one_active_project")
      .on(table.projectId)
      .where(sql`${table.projectId} IS NOT NULL AND ${table.status} <> 'cancelled'`),
    uniqueIndex("orders_idempotency_unique")
      .on(table.idempotencyScope, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    check(
      "orders_status_valid",
      sql`${table.status} IN ('awaiting_payment','payment_received','in_progress','ready','completed','cancelled')`,
    ),
  ],
);

export const orderSnapshots = pgTable("order_snapshots", {
  orderId: uuid("order_id")
    .primaryKey()
    .references(() => orders.id, { onDelete: "cascade" }),
  document: jsonb("document").$type<Record<string, unknown>>().notNull(),
  productConfig: jsonb("product_config").$type<Record<string, unknown>>().notNull(),
  sizeSnapshot: jsonb("size_snapshot").$type<Record<string, unknown>>().default({}).notNull(),
  productionSnapshot: jsonb("production_snapshot")
    .$type<Record<string, unknown>>()
    .default({})
    .notNull(),
  assets: jsonb("assets").$type<Record<string, unknown>>().default({}).notNull(),
  photoIds: jsonb("photo_ids").$type<string[]>().default([]).notNull(),
  quoteLines: jsonb("quote_lines").$type<unknown[]>().default([]).notNull(),
  acknowledgedWarnings: jsonb("acknowledged_warnings")
    .$type<Array<{ id: string; code: string; message: string }>>()
    .default([])
    .notNull(),
  createdAt: createdAt(),
});

export const orderStatusEvents = pgTable(
  "order_status_events",
  {
    id: id(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    fromStatus: text("from_status"),
    toStatus: text("to_status").notNull(),
    actorType: text("actor_type").notNull(),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    note: text("note"),
    customerMessage: text("customer_message"),
    productionStage: text("production_stage"),
    reopened: boolean("reopened").default(false).notNull(),
    createdAt: createdAt(),
  },
  (table) => [index("order_status_events_order_created_idx").on(table.orderId, table.createdAt)],
);

export const orderPayments = pgTable(
  "order_payments",
  {
    id: id(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    kind: text("kind").notNull(),
    amountMinor: integer("amount_minor").notNull(),
    bankName: text("bank_name"),
    bankAccountId: uuid("bank_account_id").references(() => pricingBankAccounts.id, {
      onDelete: "set null",
    }),
    reference: text("reference"),
    transactionId: text("transaction_id"),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull(),
    note: text("note").default("").notNull(),
    recordedBy: uuid("recorded_by").references(() => users.id, { onDelete: "set null" }),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidReason: text("void_reason"),
    voidedBy: uuid("voided_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (table) => [index("order_payments_order_created_idx").on(table.orderId, table.createdAt)],
);

export const orderPaymentReports = pgTable(
  "order_payment_reports",
  {
    id: id(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    bankName: text("bank_name").notNull(),
    reference: text("reference").notNull(),
    status: text("status").default("pending").notNull(),
    createdAt: createdAt(),
    dismissedAt: timestamp("dismissed_at", { withTimezone: true }),
    dismissedBy: uuid("dismissed_by").references(() => users.id, { onDelete: "set null" }),
  },
  (table) => [
    uniqueIndex("order_payment_reports_one_pending")
      .on(table.orderId)
      .where(sql`${table.status} = 'pending'`),
    index("order_payment_reports_order_idx").on(table.orderId, table.createdAt),
  ],
);

export const orderConsents = pgTable("order_consents", {
  id: id(),
  orderId: uuid("order_id")
    .notNull()
    .unique()
    .references(() => orders.id, { onDelete: "restrict" }),
  textVersion: text("text_version").notNull(),
  privacyPageVersion: text("privacy_page_version").notNull(),
  consentText: text("consent_text").notNull(),
  ipHash: text("ip_hash"),
  userAgentSummary: text("user_agent_summary").default("").notNull(),
  shownAt: timestamp("shown_at", { withTimezone: true }).notNull(),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).defaultNow().notNull(),
});

export const orderInternalNotes = pgTable("order_internal_notes", {
  id: id(),
  orderId: uuid("order_id")
    .notNull()
    .references(() => orders.id, { onDelete: "restrict" }),
  authorUserId: uuid("author_user_id").references(() => users.id, { onDelete: "set null" }),
  body: text("body").notNull(),
  createdAt: createdAt(),
});
export const orderProductionCopies = pgTable("order_production_copies", {
  id: id(),
  orderId: uuid("order_id")
    .notNull()
    .references(() => orders.id, { onDelete: "restrict" }),
  revision: integer("revision").default(1).notNull(),
  status: text("status").default("active").notNull(),
  document: jsonb("document").$type<Record<string, unknown>>().notNull(),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
});
export const orderProductionCopyRevisions = pgTable("order_production_copy_revisions", {
  id: id(),
  copyId: uuid("copy_id")
    .notNull()
    .references(() => orderProductionCopies.id, { onDelete: "restrict" }),
  revision: integer("revision").notNull(),
  document: jsonb("document").$type<Record<string, unknown>>().notNull(),
  actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
  note: text("note").default("").notNull(),
  createdAt: createdAt(),
});
export const orderRenderOutputs = pgTable("order_render_outputs", {
  id: id(),
  orderId: uuid("order_id")
    .notNull()
    .references(() => orders.id, { onDelete: "cascade" }),
  format: text("format").default("print_pdf").notNull(),
  status: text("status").default("pending").notNull(),
  objectKey: text("object_key"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const auditLog = pgTable(
  "audit_log",
  {
    id: id(),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    index("audit_log_actor_user_id_idx").on(table.actorUserId),
    index("audit_log_entity_idx").on(table.entityType, table.entityId),
    index("audit_log_created_at_idx").on(table.createdAt),
  ],
);

export const schema = {
  users,
  accounts,
  sessions,
  verificationTokens,
  twoFactorRecoveryCodes,
  adminSetupTokens,
  adminInvitations,
  authAttempts,
  guestSessions,
  catalogGroups,
  series,
  themes,
  templates,
  templateGroups,
  templateVersions,
  templateAssets,
  templateAssetVersions,
  templateAssetUploads,
  siteSettings,
  projects,
  projectProductConfigs,
  photos,
  photoDerivatives,
  documents,
  documentVersions,
  projectActivity,
  projectShareLinks,
  productEvents,
  uploadSessions,
  featureFlags,
  files,
  idempotencyKeys,
  priceLists,
  priceListVersions,
  pricingBankAccounts,
  pricingDesignerGrants,
  orders,
  orderSnapshots,
  orderStatusEvents,
  orderPayments,
  orderPaymentReports,
  orderConsents,
  orderInternalNotes,
  orderProductionCopies,
  orderProductionCopyRevisions,
  orderRenderOutputs,
  auditLog,
};

export type DatabaseSchema = typeof schema;
export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type GuestSession = typeof guestSessions.$inferSelect;
export type CatalogGroup = typeof catalogGroups.$inferSelect;
export type Series = typeof series.$inferSelect;
export type Template = typeof templates.$inferSelect;
export type TemplateVersion = typeof templateVersions.$inferSelect;
export type TemplateAsset = typeof templateAssets.$inferSelect;
export type TemplateAssetVersion = typeof templateAssetVersions.$inferSelect;
export type TemplateAssetUpload = typeof templateAssetUploads.$inferSelect;
export type SiteSetting = typeof siteSettings.$inferSelect;
export type Project = typeof projects.$inferSelect;
export type ProjectProductConfig = typeof projectProductConfigs.$inferSelect;
export type Photo = typeof photos.$inferSelect;
export type PhotoDerivative = typeof photoDerivatives.$inferSelect;
export type Document = typeof documents.$inferSelect;
export type DocumentVersion = typeof documentVersions.$inferSelect;
export type Order = typeof orders.$inferSelect;
export type OrderSnapshot = typeof orderSnapshots.$inferSelect;
export type OrderStatusEvent = typeof orderStatusEvents.$inferSelect;
export type OrderPayment = typeof orderPayments.$inferSelect;
export type OrderPaymentReport = typeof orderPaymentReports.$inferSelect;
export type OrderConsent = typeof orderConsents.$inferSelect;
export type ProjectActivity = typeof projectActivity.$inferSelect;
export type ProjectShareLink = typeof projectShareLinks.$inferSelect;
export type ProductEvent = typeof productEvents.$inferSelect;
export type UploadSession = typeof uploadSessions.$inferSelect;
export type FeatureFlag = typeof featureFlags.$inferSelect;
export type PriceListRow = typeof priceLists.$inferSelect;
export type PriceListVersionRow = typeof priceListVersions.$inferSelect;
export type PricingBankAccountRow = typeof pricingBankAccounts.$inferSelect;
export type PricingDesignerGrantRow = typeof pricingDesignerGrants.$inferSelect;
