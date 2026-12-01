import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  char,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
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

export const templateStatusEnum = pgEnum("template_status", ["draft", "published", "archived"]);

export const projectStatusEnum = pgEnum("project_status", ["draft", "archived"]);

export const fileStatusEnum = pgEnum("file_status", ["pending", "ready", "failed"]);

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
    // Scaffold only. Encrypt this value with a KMS-backed key in Phase 9.
    twoFactorSecret: text("two_factor_secret"),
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
    priceFromMinor: integer("price_from_minor").notNull(),
    currency: char("currency", { length: 3 }).default("ETB").notNull(),
    status: templateStatusEnum("status").default("published").notNull(),
    isCustom: boolean("is_custom").default(false).notNull(),
    sortOrder: integer("sort_order").default(0).notNull(),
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
    title: text("title").notNull(),
    status: projectStatusEnum("status").default("draft").notNull(),
    productConfig: jsonb("product_config").$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index("projects_user_id_idx").on(table.userId),
    index("projects_guest_session_id_idx").on(table.guestSessionId),
    check(
      "projects_owner_check",
      sql`(${table.userId} IS NOT NULL) OR (${table.guestSessionId} IS NOT NULL)`,
    ),
  ],
);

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
  guestSessions,
  catalogGroups,
  series,
  themes,
  templates,
  templateGroups,
  siteSettings,
  projects,
  files,
  idempotencyKeys,
  auditLog,
};

export type DatabaseSchema = typeof schema;
export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type GuestSession = typeof guestSessions.$inferSelect;
export type CatalogGroup = typeof catalogGroups.$inferSelect;
export type Series = typeof series.$inferSelect;
export type Template = typeof templates.$inferSelect;
export type SiteSetting = typeof siteSettings.$inferSelect;
