import type { Database } from "@photobook/db";
import {
  auditLog as auditLogTable,
  priceListVersions,
  priceLists,
  pricingBankAccounts,
  pricingDesignerGrants,
  users,
} from "@photobook/db/schema";
import type {
  PriceListRow,
  PriceListVersionRow,
  PricingBankAccountRow,
} from "@photobook/db/schema";
import {
  diffPriceLists,
  hasValidationErrors,
  validatePriceList,
  type PriceDiffEntry,
  type PriceList,
  type PricingIssue,
} from "@photobook/pricing";
import { and, asc, desc, eq, like, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { FastifyRequest } from "fastify";

import { resolvePrivilegedSession, writeAudit } from "./admin-security";
import { HttpError } from "./http";
import { loadPrintOfferState } from "./print-offers";

export const DEFAULT_PRICE_LIST_KEY = "default";
export const UNREVIEWED_PRICE_WARNING = {
  code: "prices_unreviewed" as const,
  message: "These prices are placeholders and have not been reviewed by the owner.",
};

export interface PricingAccess {
  role: "designer" | "admin";
  canViewPrices: boolean;
  canEdit: boolean;
}

export interface PriceVersionMeta {
  id: string;
  version: number;
  status: "draft" | "published";
  changeSummary: string | null;
  createdBy: string | null;
  publishedBy: string | null;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
  isActive: boolean;
}

export interface PricingState {
  list: PriceListRow | null;
  active: PriceListVersionRow | null;
  draft: PriceListVersionRow | null;
  versions: PriceListVersionRow[];
}

export interface BankAccountDto {
  id: string;
  bankName: string;
  accountName: string;
  accountNumber: string;
  branch: string;
  instructions: string;
  active: boolean;
  sortOrder: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface AdminBankAccountDto extends BankAccountDto {
  createdAt: string;
  updatedAt: string;
}

export interface GrantDto {
  id: string;
  userId: string;
  email: string;
  name: string | null;
  canViewPrices: boolean;
  grantedBy: string | null;
  grantedByEmail: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PricingAuditDto {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  actorEmail: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

function normaliseStatus(status: string): "draft" | "published" {
  return status === "published" ? "published" : "draft";
}

export function versionMeta(
  row: PriceListVersionRow,
  activeVersionId: string | null,
): PriceVersionMeta {
  return {
    id: row.id,
    version: row.version,
    status: normaliseStatus(row.status),
    changeSummary: row.changeSummary,
    createdBy: row.createdBy,
    publishedBy: row.publishedBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
    isActive: row.id === activeVersionId,
  };
}

export function bankAccountDto(row: PricingBankAccountRow, includeAudit: true): AdminBankAccountDto;
export function bankAccountDto(row: PricingBankAccountRow, includeAudit: false): BankAccountDto;
export function bankAccountDto(row: PricingBankAccountRow, includeAudit: boolean): BankAccountDto {
  return {
    id: row.id,
    bankName: row.bankName,
    accountName: row.accountName,
    accountNumber: row.accountNumber,
    branch: row.branch,
    instructions: row.instructions,
    active: row.active,
    sortOrder: row.sortOrder,
    ...(includeAudit
      ? { createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() }
      : {}),
  };
}

export async function listBankAccounts(db: Database): Promise<PricingBankAccountRow[]> {
  return db
    .select()
    .from(pricingBankAccounts)
    .orderBy(asc(pricingBankAccounts.sortOrder), asc(pricingBankAccounts.createdAt));
}

export async function listActiveBankAccounts(db: Database): Promise<PricingBankAccountRow[]> {
  return db
    .select()
    .from(pricingBankAccounts)
    .where(eq(pricingBankAccounts.active, true))
    .orderBy(asc(pricingBankAccounts.sortOrder), asc(pricingBankAccounts.createdAt));
}

export async function listGrants(db: Database): Promise<GrantDto[]> {
  const grantor = alias(users, "grantor");
  const rows = await db
    .select({
      grant: pricingDesignerGrants,
      email: users.email,
      name: users.name,
      grantedByEmail: grantor.email,
    })
    .from(pricingDesignerGrants)
    .innerJoin(users, eq(pricingDesignerGrants.userId, users.id))
    .leftJoin(grantor, eq(pricingDesignerGrants.grantedBy, grantor.id))
    .orderBy(asc(users.email));
  return rows.map((row) => ({
    id: row.grant.id,
    userId: row.grant.userId,
    email: row.email,
    name: row.name,
    canViewPrices: row.grant.canViewPrices,
    grantedBy: row.grant.grantedBy,
    grantedByEmail: row.grantedByEmail,
    createdAt: row.grant.createdAt.toISOString(),
    updatedAt: row.grant.updatedAt.toISOString(),
  }));
}

export async function listPricingAudit(db: Database, limit = 30): Promise<PricingAuditDto[]> {
  const rows = await db
    .select({
      id: auditLogTable.id,
      action: auditLogTable.action,
      entityType: auditLogTable.entityType,
      entityId: auditLogTable.entityId,
      actorEmail: users.email,
      metadata: auditLogTable.metadata,
      createdAt: auditLogTable.createdAt,
    })
    .from(auditLogTable)
    .leftJoin(users, eq(auditLogTable.actorUserId, users.id))
    .where(or(like(auditLogTable.action, "pricing.%"), like(auditLogTable.action, "payment.%")))
    .orderBy(desc(auditLogTable.createdAt), desc(auditLogTable.id))
    .limit(limit);
  return rows.map((row) => ({
    id: row.id,
    action: row.action,
    entityType: row.entityType,
    entityId: row.entityId,
    actorEmail: row.actorEmail,
    metadata: row.metadata,
    createdAt: row.createdAt.toISOString(),
  }));
}

export async function loadPricingState(db: Database): Promise<PricingState> {
  const [list] = await db
    .select()
    .from(priceLists)
    .where(eq(priceLists.key, DEFAULT_PRICE_LIST_KEY))
    .limit(1);
  if (!list) return { list: null, active: null, draft: null, versions: [] };
  const versions = await db
    .select()
    .from(priceListVersions)
    .where(eq(priceListVersions.priceListId, list.id))
    .orderBy(desc(priceListVersions.version));
  const active =
    versions.find(
      (row) => row.id === list.activeVersionId && normaliseStatus(row.status) === "published",
    ) ?? null;
  const draft = versions.find((row) => normaliseStatus(row.status) === "draft") ?? null;
  return { list, active, draft, versions };
}

export async function loadActivePricing(
  db: Database,
): Promise<{ list: PriceListRow; version: PriceListVersionRow }> {
  const state = await loadPricingState(db);
  if (!state.list || !state.active) {
    throw new HttpError(503, "No active price list is configured.");
  }
  return { list: state.list, version: state.active };
}

export function pricingSizeOptions(
  rules: Awaited<ReturnType<typeof loadPrintOfferState>>["rules"],
): Array<{ key: string; label: string }> {
  return rules.sizes.map((entry) => ({ key: entry.key, label: entry.label }));
}

export function validateAgainstSizes(
  document: PriceList,
  sizes: Array<{ key: string }>,
): PricingIssue[] {
  return validatePriceList(document, { sizeKeys: sizes.map((entry) => entry.key) });
}

export function assertPublishable(issues: PricingIssue[], context: string): void {
  if (!hasValidationErrors(issues)) return;
  throw new HttpError(422, `Fix price list errors before ${context}.`, {
    code: "invalid_price_list",
    issues,
  });
}

export async function resolvePricingAccess(
  request: FastifyRequest,
  db: Database,
): Promise<{ access: PricingAccess; userId: string; isAdmin: boolean }> {
  const session = await resolvePrivilegedSession(request, db);
  if (session.role === "admin") {
    return {
      access: { role: "admin", canViewPrices: true, canEdit: true },
      userId: session.userId,
      isAdmin: true,
    };
  }
  const [grant] = await db
    .select()
    .from(pricingDesignerGrants)
    .where(eq(pricingDesignerGrants.userId, session.userId))
    .limit(1);
  const canViewPrices = Boolean(grant?.canViewPrices);
  return {
    access: { role: "designer", canViewPrices, canEdit: false },
    userId: session.userId,
    isAdmin: false,
  };
}

export function requirePriceRead(access: PricingAccess): void {
  if (!access.canViewPrices) {
    throw new HttpError(403, "Pricing read access is not granted.");
  }
}

async function ensureDefaultList(tx: Database): Promise<PriceListRow> {
  const [existing] = await tx
    .select()
    .from(priceLists)
    .where(eq(priceLists.key, DEFAULT_PRICE_LIST_KEY))
    .limit(1);
  if (existing) return existing;
  await tx
    .insert(priceLists)
    .values({ key: DEFAULT_PRICE_LIST_KEY, name: "Default price list" })
    .onConflictDoNothing({ target: priceLists.key });
  const [created] = await tx
    .select()
    .from(priceLists)
    .where(eq(priceLists.key, DEFAULT_PRICE_LIST_KEY))
    .limit(1);
  if (!created) throw new HttpError(500, "Could not create the default price list.");
  return created;
}

function priceListSummary(document: PriceList): Record<string, unknown> {
  return {
    papers: document.papers.length,
    bindings: document.bindings.length,
    covers: document.covers.length,
    extras: document.extras.length,
    pricesReviewed: document.settings.pricesReviewed,
    currency: document.settings.currency,
  };
}

export async function saveDraftDocument(
  db: Database,
  input: {
    document: PriceList;
    changeSummary?: string | null | undefined;
    actorUserId: string;
    requestId: string;
    action?: string;
    metadata?: Record<string, unknown>;
    sizes: Array<{ key: string }>;
  },
): Promise<{ draft: PriceListVersionRow; validation: PricingIssue[] }> {
  const summary =
    input.changeSummary === undefined
      ? undefined
      : input.changeSummary && input.changeSummary.trim().length > 0
        ? input.changeSummary.trim()
        : null;
  const now = new Date();
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Database;
    const list = await ensureDefaultList(txDb);
    const [draft] = await tx
      .select()
      .from(priceListVersions)
      .where(and(eq(priceListVersions.priceListId, list.id), eq(priceListVersions.status, "draft")))
      .limit(1)
      .for("update");

    let saved: PriceListVersionRow;
    if (draft) {
      const [updated] = await tx
        .update(priceListVersions)
        .set({
          document: input.document,
          updatedAt: now,
          ...(summary === undefined ? {} : { changeSummary: summary }),
        })
        .where(eq(priceListVersions.id, draft.id))
        .returning();
      if (!updated) throw new HttpError(500, "Could not save the price list draft.");
      saved = updated;
    } else {
      const maxRows = await tx
        .select({ version: sql<number>`max(${priceListVersions.version})` })
        .from(priceListVersions)
        .where(eq(priceListVersions.priceListId, list.id));
      const nextVersion = Number(maxRows[0]?.version ?? 0) + 1;
      const [created] = await tx
        .insert(priceListVersions)
        .values({
          priceListId: list.id,
          version: nextVersion,
          status: "draft",
          document: input.document,
          changeSummary: summary ?? null,
          createdBy: input.actorUserId,
          updatedAt: now,
        })
        .returning();
      if (!created) throw new HttpError(500, "Could not create the price list draft.");
      saved = created;
    }

    await tx.update(priceLists).set({ updatedAt: now }).where(eq(priceLists.id, list.id));

    await writeAudit(txDb, {
      actorUserId: input.actorUserId,
      action: input.action ?? "pricing.draft.save",
      entityType: "price_list_version",
      entityId: saved.id,
      requestId: input.requestId,
      before: draft ? { version: draft.version, changeSummary: draft.changeSummary } : undefined,
      after: {
        version: saved.version,
        changeSummary: saved.changeSummary,
        ...priceListSummary(saved.document),
      },
      ...(input.metadata === undefined ? {} : { metadata: input.metadata }),
    });

    return {
      draft: saved,
      validation: validateAgainstSizes(saved.document, input.sizes),
    };
  });
}

export async function publishDraft(
  db: Database,
  input: {
    actorUserId: string;
    requestId: string;
    changeSummary?: string | undefined;
    sizes: Array<{ key: string }>;
  },
): Promise<{ version: PriceListVersionRow; validation: PricingIssue[] }> {
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Database;
    const [list] = await tx
      .select()
      .from(priceLists)
      .where(eq(priceLists.key, DEFAULT_PRICE_LIST_KEY))
      .limit(1)
      .for("update");
    if (!list) throw new HttpError(409, "There is no draft price list to publish.");
    const [draft] = await tx
      .select()
      .from(priceListVersions)
      .where(and(eq(priceListVersions.priceListId, list.id), eq(priceListVersions.status, "draft")))
      .limit(1)
      .for("update");
    if (!draft) throw new HttpError(409, "There is no draft price list to publish.");

    const validation = validateAgainstSizes(draft.document, input.sizes);
    assertPublishable(validation, "publishing");

    const now = new Date();
    const summary =
      input.changeSummary && input.changeSummary.trim().length > 0
        ? input.changeSummary.trim()
        : draft.changeSummary;
    const [published] = await tx
      .update(priceListVersions)
      .set({
        status: "published",
        publishedBy: input.actorUserId,
        publishedAt: now,
        updatedAt: now,
        ...(summary !== draft.changeSummary ? { changeSummary: summary } : {}),
      })
      .where(eq(priceListVersions.id, draft.id))
      .returning();
    if (!published) throw new HttpError(500, "Could not publish the price list.");

    await tx
      .update(priceLists)
      .set({ activeVersionId: published.id, updatedAt: now })
      .where(eq(priceLists.id, list.id));

    await writeAudit(txDb, {
      actorUserId: input.actorUserId,
      action: "pricing.version.publish",
      entityType: "price_list_version",
      entityId: published.id,
      requestId: input.requestId,
      before: { activeVersionId: list.activeVersionId },
      after: {
        activeVersionId: published.id,
        version: published.version,
        changeSummary: published.changeSummary,
        ...priceListSummary(published.document),
      },
    });

    return { version: published, validation };
  });
}

export async function deleteDraft(
  db: Database,
  input: { actorUserId: string; requestId: string },
): Promise<PriceListVersionRow | null> {
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Database;
    const [list] = await tx
      .select()
      .from(priceLists)
      .where(eq(priceLists.key, DEFAULT_PRICE_LIST_KEY))
      .limit(1)
      .for("update");
    if (!list) return null;
    const [removed] = await tx
      .delete(priceListVersions)
      .where(and(eq(priceListVersions.priceListId, list.id), eq(priceListVersions.status, "draft")))
      .returning();
    if (!removed) return null;
    await writeAudit(txDb, {
      actorUserId: input.actorUserId,
      action: "pricing.draft.delete",
      entityType: "price_list_version",
      entityId: removed.id,
      requestId: input.requestId,
      before: { version: removed.version, changeSummary: removed.changeSummary },
    });
    return removed;
  });
}

export async function restoreVersionToDraft(
  db: Database,
  input: {
    versionId: string;
    actorUserId: string;
    requestId: string;
    changeSummary?: string | undefined;
    sizes: Array<{ key: string }>;
  },
): Promise<{ draft: PriceListVersionRow; validation: PricingIssue[] }> {
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Database;
    const list = await ensureDefaultList(txDb);
    const [source] = await tx
      .select()
      .from(priceListVersions)
      .where(
        and(eq(priceListVersions.id, input.versionId), eq(priceListVersions.priceListId, list.id)),
      )
      .limit(1);
    if (!source) throw new HttpError(404, "Price list version not found.");
    if (normaliseStatus(source.status) !== "published") {
      throw new HttpError(400, "Only a published price list version can be restored.");
    }

    const [existingDraft] = await tx
      .select()
      .from(priceListVersions)
      .where(and(eq(priceListVersions.priceListId, list.id), eq(priceListVersions.status, "draft")))
      .limit(1)
      .for("update");
    const now = new Date();
    const summary =
      input.changeSummary && input.changeSummary.trim().length > 0
        ? input.changeSummary.trim()
        : `Restored from version ${source.version}.`;

    let draft: PriceListVersionRow;
    if (existingDraft) {
      const [updated] = await tx
        .update(priceListVersions)
        .set({
          document: source.document,
          changeSummary: summary,
          updatedAt: now,
        })
        .where(eq(priceListVersions.id, existingDraft.id))
        .returning();
      if (!updated) throw new HttpError(500, "Could not restore the price list draft.");
      draft = updated;
    } else {
      const maxRows = await tx
        .select({ version: sql<number>`max(${priceListVersions.version})` })
        .from(priceListVersions)
        .where(eq(priceListVersions.priceListId, list.id));
      const nextVersion = Number(maxRows[0]?.version ?? 0) + 1;
      const [created] = await tx
        .insert(priceListVersions)
        .values({
          priceListId: list.id,
          version: nextVersion,
          status: "draft",
          document: source.document,
          changeSummary: summary,
          createdBy: input.actorUserId,
          updatedAt: now,
        })
        .returning();
      if (!created) throw new HttpError(500, "Could not restore the price list draft.");
      draft = created;
    }

    await writeAudit(txDb, {
      actorUserId: input.actorUserId,
      action: "pricing.version.restore",
      entityType: "price_list_version",
      entityId: draft.id,
      requestId: input.requestId,
      before: existingDraft
        ? { draftVersion: existingDraft.version, changeSummary: existingDraft.changeSummary }
        : undefined,
      after: {
        draftVersion: draft.version,
        restoredFromVersionId: source.id,
        restoredFromVersion: source.version,
        changeSummary: draft.changeSummary,
      },
    });

    return {
      draft,
      validation: validateAgainstSizes(draft.document, input.sizes),
    };
  });
}

export async function getVersionDocument(
  db: Database,
  versionId: string,
): Promise<{ version: PriceListVersionRow; activeVersionId: string | null }> {
  const [version] = await db
    .select()
    .from(priceListVersions)
    .where(eq(priceListVersions.id, versionId))
    .limit(1);
  if (!version) throw new HttpError(404, "Price list version not found.");
  const [list] = await db
    .select({ activeVersionId: priceLists.activeVersionId })
    .from(priceLists)
    .where(eq(priceLists.id, version.priceListId))
    .limit(1);
  return { version, activeVersionId: list?.activeVersionId ?? null };
}

export async function diffVersions(
  db: Database,
  fromId: string,
  toId: string,
): Promise<{
  from: PriceVersionMeta;
  to: PriceVersionMeta;
  entries: PriceDiffEntry[];
}> {
  const [fromResult, toResult] = await Promise.all([
    getVersionDocument(db, fromId),
    getVersionDocument(db, toId),
  ]);
  return {
    from: versionMeta(fromResult.version, fromResult.activeVersionId),
    to: versionMeta(toResult.version, toResult.activeVersionId),
    entries: diffPriceLists(fromResult.version.document, toResult.version.document),
  };
}

export async function buildPricingOverview(
  db: Database,
  access: PricingAccess,
  isAdmin: boolean,
): Promise<Record<string, unknown>> {
  const offerState = await loadPrintOfferState(db);
  const sizes = pricingSizeOptions(offerState.rules);
  const base = {
    access,
    sizes,
  };
  if (!access.canViewPrices) {
    return {
      ...base,
      active: null,
      draft: null,
      activeDocument: null,
      draftDocument: null,
      validation: { active: [], draft: [] },
      versions: [],
      designers: [],
      bankAccounts: [],
      grants: [],
      audit: [],
    };
  }

  const state = await loadPricingState(db);
  const activeVersionId = state.list?.activeVersionId ?? null;
  const versions = state.versions.map((row) => versionMeta(row, activeVersionId));
  const activeDocument = state.active?.document ?? null;
  const draftDocument = state.draft?.document ?? null;

  let bankAccounts: BankAccountDto[] = [];
  let grants: GrantDto[] = [];
  let audit: PricingAuditDto[] = [];
  let designers: Array<{ id: string; email: string; name: string | null }> = [];
  if (isAdmin) {
    const [banks, grantRows, auditRows, designerRows] = await Promise.all([
      listBankAccounts(db),
      listGrants(db),
      listPricingAudit(db),
      db
        .select({ id: users.id, email: users.email, name: users.name })
        .from(users)
        .where(eq(users.role, "designer"))
        .orderBy(asc(users.email)),
    ]);
    bankAccounts = banks.map((row) => bankAccountDto(row, true));
    grants = grantRows;
    audit = auditRows;
    designers = designerRows;
  }

  return {
    ...base,
    active: state.active ? versionMeta(state.active, activeVersionId) : null,
    draft: state.draft ? versionMeta(state.draft, activeVersionId) : null,
    activeDocument,
    draftDocument,
    validation: {
      active: activeDocument ? validateAgainstSizes(activeDocument, sizes) : [],
      draft: draftDocument ? validateAgainstSizes(draftDocument, sizes) : [],
    },
    versions,
    designers,
    bankAccounts,
    grants,
    audit,
  };
}
