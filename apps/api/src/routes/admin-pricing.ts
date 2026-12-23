import type { Database } from "@photobook/db";
import { pricingBankAccounts, pricingDesignerGrants, users } from "@photobook/db/schema";
import {
  exportPaperCsv,
  importPaperCsv,
  priceListSchema,
  PricingCsvError,
  type PriceList,
} from "@photobook/pricing";
import { eq } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";

import { requireAdminMutation, resolveAdminSession, writeAudit } from "../lib/admin-security";
import { HttpError, requireDatabase } from "../lib/http";
import { loadPrintOfferState } from "../lib/print-offers";
import {
  bankAccountDto,
  buildPricingOverview,
  deleteDraft,
  diffVersions,
  getVersionDocument,
  listBankAccounts,
  listGrants,
  loadPricingState,
  publishDraft,
  requirePriceRead,
  resolvePricingAccess,
  restoreVersionToDraft,
  saveDraftDocument,
  validateAgainstSizes,
  versionMeta,
} from "../lib/pricing";
import {
  adminBankAccountSchema,
  bankAccountCreateSchema,
  bankAccountDeleteResponseSchema,
  bankAccountUpdateSchema,
  pricingDiffResponseSchema,
  pricingDraftDeleteResponseSchema,
  pricingDraftResponseSchema,
  pricingGrantDeleteResponseSchema,
  pricingGrantPutSchema,
  pricingGrantSchema,
  pricingIssueSchema,
  pricingOverviewSchema,
  pricingProblemSchema,
  pricingPublishResponseSchema,
  pricingVersionDetailSchema,
  priceVersionMetaSchema,
} from "../lib/pricing-schemas";
import { problemResponses } from "../schemas";

const pricingResponses = { ...problemResponses, 422: pricingProblemSchema };

const versionParamsSchema = z.object({ versionId: z.uuid() });
const grantParamsSchema = z.object({ userId: z.uuid() });
const bankParamsSchema = z.object({ id: z.uuid() });

const putDraftBodySchema = z
  .object({
    document: priceListSchema,
    changeSummary: z.string().max(500).nullable().optional(),
  })
  .strict();

const publishBodySchema = z
  .object({ changeSummary: z.string().max(500).optional() })
  .strict()
  .default({});

const restoreBodySchema = publishBodySchema;

const importCsvBodySchema = z
  .object({
    csv: z.string().min(1).max(2_000_000),
    changeSummary: z.string().max(500).optional(),
  })
  .strict();

const diffQuerySchema = z.object({ from: z.uuid(), to: z.uuid() });
const exportQuerySchema = z.object({ versionId: z.uuid().optional() });

const draftStateResponseSchema = z.object({
  draft: priceVersionMetaSchema.nullable(),
  document: priceListSchema.nullable(),
  validation: z.array(pricingIssueSchema),
});

async function sizesFromCatalog(db: Database): Promise<Array<{ key: string; label: string }>> {
  const state = await loadPrintOfferState(db);
  return state.rules.sizes.map((entry) => ({ key: entry.key, label: entry.label }));
}

async function draftResponse(db: Database) {
  const state = await loadPricingState(db);
  const activeVersionId = state.list?.activeVersionId ?? null;
  const sizes = await sizesFromCatalog(db);
  return {
    draft: state.draft ? versionMeta(state.draft, activeVersionId) : null,
    document: state.draft?.document ?? null,
    validation: state.draft ? validateAgainstSizes(state.draft.document, sizes) : [],
  };
}

export const adminPricingRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/pricing",
    {
      schema: {
        tags: ["admin-pricing"],
        summary: "Pricing workspace overview for admins and granted designers",
        response: { 200: pricingOverviewSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const { access, isAdmin } = await resolvePricingAccess(request, db);
      reply.header("cache-control", "no-store");
      return (await buildPricingOverview(db, access, isAdmin)) as unknown as z.infer<
        typeof pricingOverviewSchema
      >;
    },
  );

  app.get(
    "/pricing/draft",
    {
      schema: {
        tags: ["admin-pricing"],
        summary: "Read the current mutable price-list draft",
        response: { 200: draftStateResponseSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const { access } = await resolvePricingAccess(request, db);
      requirePriceRead(access);
      reply.header("cache-control", "no-store");
      return draftResponse(db);
    },
  );

  app.put(
    "/pricing/draft",
    {
      schema: {
        tags: ["admin-pricing"],
        summary: "Create or replace the mutable price-list draft",
        body: putDraftBodySchema,
        response: { 200: pricingDraftResponseSchema, ...pricingResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const admin = await requireAdminMutation(request, db);
      const sizes = await sizesFromCatalog(db);
      const saved = await saveDraftDocument(db, {
        document: request.body.document,
        changeSummary: request.body.changeSummary,
        actorUserId: admin.userId,
        requestId: request.id,
        sizes,
      });
      const state = await loadPricingState(db);
      reply.header("cache-control", "no-store");
      return {
        draft: versionMeta(saved.draft, state.list?.activeVersionId ?? null),
        document: saved.draft.document,
        validation: saved.validation,
      };
    },
  );

  app.delete(
    "/pricing/draft",
    {
      schema: {
        tags: ["admin-pricing"],
        summary: "Discard the mutable price-list draft",
        response: { 200: pricingDraftDeleteResponseSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const admin = await requireAdminMutation(request, db);
      const removed = await deleteDraft(db, {
        actorUserId: admin.userId,
        requestId: request.id,
      });
      reply.header("cache-control", "no-store");
      return { deleted: Boolean(removed) };
    },
  );

  app.post(
    "/pricing/publish",
    {
      schema: {
        tags: ["admin-pricing"],
        summary: "Publish the draft and make it the active immutable price list",
        body: publishBodySchema,
        response: { 200: pricingPublishResponseSchema, ...pricingResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const admin = await requireAdminMutation(request, db);
      const sizes = await sizesFromCatalog(db);
      const published = await publishDraft(db, {
        actorUserId: admin.userId,
        requestId: request.id,
        changeSummary: request.body.changeSummary,
        sizes,
      });
      const state = await loadPricingState(db);
      reply.header("cache-control", "no-store");
      return {
        version: versionMeta(
          published.version,
          state.list?.activeVersionId ?? published.version.id,
        ),
        activeDocument: published.version.document,
        validation: published.validation,
      };
    },
  );

  app.get(
    "/pricing/versions",
    {
      schema: {
        tags: ["admin-pricing"],
        summary: "List price-list versions newest first",
        response: {
          200: z.object({ items: z.array(priceVersionMetaSchema) }),
          ...problemResponses,
        },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const { access } = await resolvePricingAccess(request, db);
      requirePriceRead(access);
      const state = await loadPricingState(db);
      const activeVersionId = state.list?.activeVersionId ?? null;
      reply.header("cache-control", "no-store");
      return { items: state.versions.map((row) => versionMeta(row, activeVersionId)) };
    },
  );

  app.get(
    "/pricing/versions/:versionId",
    {
      schema: {
        tags: ["admin-pricing"],
        summary: "Read one immutable price-list version document",
        params: versionParamsSchema,
        response: { 200: pricingVersionDetailSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const { access } = await resolvePricingAccess(request, db);
      requirePriceRead(access);
      const { version, activeVersionId } = await getVersionDocument(db, request.params.versionId);
      reply.header("cache-control", "no-store");
      return { version: versionMeta(version, activeVersionId), document: version.document };
    },
  );

  app.get(
    "/pricing/diff",
    {
      schema: {
        tags: ["admin-pricing"],
        summary: "Diff two price-list versions",
        querystring: diffQuerySchema,
        response: { 200: pricingDiffResponseSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const { access } = await resolvePricingAccess(request, db);
      requirePriceRead(access);
      const result = await diffVersions(db, request.query.from, request.query.to);
      reply.header("cache-control", "no-store");
      return result as unknown as z.infer<typeof pricingDiffResponseSchema>;
    },
  );

  app.post(
    "/pricing/versions/:versionId/restore",
    {
      schema: {
        tags: ["admin-pricing"],
        summary: "Restore a published version into the mutable draft",
        params: versionParamsSchema,
        body: restoreBodySchema,
        response: { 200: pricingDraftResponseSchema, ...pricingResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const admin = await requireAdminMutation(request, db);
      const sizes = await sizesFromCatalog(db);
      const restored = await restoreVersionToDraft(db, {
        versionId: request.params.versionId,
        actorUserId: admin.userId,
        requestId: request.id,
        changeSummary: request.body.changeSummary,
        sizes,
      });
      const state = await loadPricingState(db);
      reply.header("cache-control", "no-store");
      return {
        draft: versionMeta(restored.draft, state.list?.activeVersionId ?? null),
        document: restored.draft.document,
        validation: restored.validation,
      };
    },
  );

  app.get(
    "/pricing/export.csv",
    {
      schema: {
        tags: ["admin-pricing"],
        summary: "Export paper pricing as CSV",
        querystring: exportQuerySchema,
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const { access } = await resolvePricingAccess(request, db);
      requirePriceRead(access);
      let document: PriceList;
      let filename: string;
      if (request.query.versionId) {
        const { version } = await getVersionDocument(db, request.query.versionId);
        document = version.document;
        filename = `price-list-v${version.version}.csv`;
      } else {
        const state = await loadPricingState(db);
        const source = state.draft ?? state.active;
        if (!source) throw new HttpError(404, "No price list version is available to export.");
        document = source.document;
        filename = `price-list-v${source.version}-${source.status}.csv`;
      }
      reply.header("cache-control", "no-store");
      reply.header("content-type", "text/csv; charset=utf-8");
      reply.header("content-disposition", `attachment; filename="${filename}"`);
      return reply.send(exportPaperCsv(document));
    },
  );

  app.post(
    "/pricing/import.csv",
    {
      schema: {
        tags: ["admin-pricing"],
        summary: "Import paper pricing from CSV into the draft",
        body: importCsvBodySchema,
        response: { 200: pricingDraftResponseSchema, ...pricingResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const admin = await requireAdminMutation(request, db);
      const state = await loadPricingState(db);
      const base = state.draft?.document ?? state.active?.document;
      if (!base) {
        throw new HttpError(409, "There is no active or draft price list to import into.");
      }
      let document: PriceList;
      try {
        document = importPaperCsv(request.body.csv, base);
      } catch (error) {
        if (error instanceof PricingCsvError) {
          throw new HttpError(422, error.message, {
            code: "csv_invalid",
            issues: error.issues,
          });
        }
        throw error;
      }
      const sizes = await sizesFromCatalog(db);
      const saved = await saveDraftDocument(db, {
        document,
        changeSummary: request.body.changeSummary ?? "Imported paper prices from CSV.",
        actorUserId: admin.userId,
        requestId: request.id,
        action: "pricing.csv.import",
        metadata: { papers: document.papers.length },
        sizes,
      });
      const refreshed = await loadPricingState(db);
      reply.header("cache-control", "no-store");
      return {
        draft: versionMeta(saved.draft, refreshed.list?.activeVersionId ?? null),
        document: saved.draft.document,
        validation: saved.validation,
      };
    },
  );

  app.get(
    "/pricing/grants",
    {
      schema: {
        tags: ["admin-pricing"],
        summary: "List designers granted read-only price access",
        response: {
          200: z.object({ items: z.array(pricingGrantSchema) }),
          ...problemResponses,
        },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      await resolveAdminSession(request, db);
      reply.header("cache-control", "no-store");
      return { items: await listGrants(db) };
    },
  );

  app.put(
    "/pricing/grants/:userId",
    {
      schema: {
        tags: ["admin-pricing"],
        summary: "Grant or update read-only price access for a designer",
        params: grantParamsSchema,
        body: pricingGrantPutSchema,
        response: { 200: pricingGrantSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const admin = await requireAdminMutation(request, db);
      const [target] = await db
        .select({ id: users.id, email: users.email, name: users.name, role: users.role })
        .from(users)
        .where(eq(users.id, request.params.userId))
        .limit(1);
      if (!target) throw new HttpError(404, "User not found.");
      if (target.role !== "designer") {
        throw new HttpError(400, "Only designer accounts can receive pricing read access.");
      }
      const [before] = await db
        .select()
        .from(pricingDesignerGrants)
        .where(eq(pricingDesignerGrants.userId, target.id))
        .limit(1);
      const now = new Date();
      await db
        .insert(pricingDesignerGrants)
        .values({
          userId: target.id,
          canViewPrices: request.body.canViewPrices,
          grantedBy: admin.userId,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: pricingDesignerGrants.userId,
          set: {
            canViewPrices: request.body.canViewPrices,
            grantedBy: admin.userId,
            updatedAt: now,
          },
        });
      const grants = await listGrants(db);
      const saved = grants.find((entry) => entry.userId === target.id);
      if (!saved) throw new HttpError(500, "Could not save the designer grant.");
      await writeAudit(db, {
        actorUserId: admin.userId,
        action: "pricing.grant.update",
        entityType: "pricing_designer_grant",
        entityId: target.id,
        requestId: request.id,
        before: before
          ? { canViewPrices: before.canViewPrices, grantedBy: before.grantedBy }
          : undefined,
        after: { canViewPrices: saved.canViewPrices, email: target.email },
      });
      reply.header("cache-control", "no-store");
      return saved;
    },
  );

  app.delete(
    "/pricing/grants/:userId",
    {
      schema: {
        tags: ["admin-pricing"],
        summary: "Revoke a designer's price access",
        params: grantParamsSchema,
        response: { 200: pricingGrantDeleteResponseSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const admin = await requireAdminMutation(request, db);
      const [target] = await db
        .select({ id: users.id, email: users.email })
        .from(users)
        .where(eq(users.id, request.params.userId))
        .limit(1);
      const [removed] = await db
        .delete(pricingDesignerGrants)
        .where(eq(pricingDesignerGrants.userId, request.params.userId))
        .returning();
      if (removed) {
        await writeAudit(db, {
          actorUserId: admin.userId,
          action: "pricing.grant.delete",
          entityType: "pricing_designer_grant",
          entityId: request.params.userId,
          requestId: request.id,
          before: { canViewPrices: removed.canViewPrices, email: target?.email ?? null },
        });
      }
      reply.header("cache-control", "no-store");
      return { removed: Boolean(removed) };
    },
  );

  app.get(
    "/payment/bank-accounts",
    {
      schema: {
        tags: ["admin-pricing"],
        summary: "List manual-payment bank accounts for admin management",
        response: {
          200: z.object({ items: z.array(adminBankAccountSchema) }),
          ...problemResponses,
        },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      await resolveAdminSession(request, db);
      const rows = await listBankAccounts(db);
      reply.header("cache-control", "no-store");
      return { items: rows.map((row) => bankAccountDto(row, true)) };
    },
  );

  app.post(
    "/payment/bank-accounts",
    {
      schema: {
        tags: ["admin-pricing"],
        summary: "Add a manual-payment bank or mobile-money account",
        body: bankAccountCreateSchema,
        response: { 201: adminBankAccountSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const admin = await requireAdminMutation(request, db);
      const now = new Date();
      const [row] = await db
        .insert(pricingBankAccounts)
        .values({ ...request.body, createdAt: now, updatedAt: now })
        .returning();
      if (!row) throw new HttpError(500, "Could not add the bank account.");
      await writeAudit(db, {
        actorUserId: admin.userId,
        action: "payment.bank_account.create",
        entityType: "pricing_bank_account",
        entityId: row.id,
        requestId: request.id,
        after: row,
      });
      reply.header("cache-control", "no-store");
      reply.status(201);
      return bankAccountDto(row, true);
    },
  );

  app.patch(
    "/payment/bank-accounts/:id",
    {
      schema: {
        tags: ["admin-pricing"],
        summary: "Edit or deactivate a manual-payment bank account",
        params: bankParamsSchema,
        body: bankAccountUpdateSchema,
        response: { 200: adminBankAccountSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const admin = await requireAdminMutation(request, db);
      const [before] = await db
        .select()
        .from(pricingBankAccounts)
        .where(eq(pricingBankAccounts.id, request.params.id))
        .limit(1);
      if (!before) throw new HttpError(404, "Bank account not found.");
      const changes = Object.fromEntries(
        Object.entries(request.body).filter(([, value]) => value !== undefined),
      );
      const [row] = await db
        .update(pricingBankAccounts)
        .set({ ...changes, updatedAt: new Date() })
        .where(eq(pricingBankAccounts.id, request.params.id))
        .returning();
      if (!row) throw new HttpError(404, "Bank account not found.");
      await writeAudit(db, {
        actorUserId: admin.userId,
        action: "payment.bank_account.update",
        entityType: "pricing_bank_account",
        entityId: row.id,
        requestId: request.id,
        before,
        after: row,
      });
      reply.header("cache-control", "no-store");
      return bankAccountDto(row, true);
    },
  );

  app.delete(
    "/payment/bank-accounts/:id",
    {
      schema: {
        tags: ["admin-pricing"],
        summary: "Delete a manual-payment bank account",
        params: bankParamsSchema,
        response: { 200: bankAccountDeleteResponseSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const admin = await requireAdminMutation(request, db);
      const [removed] = await db
        .delete(pricingBankAccounts)
        .where(eq(pricingBankAccounts.id, request.params.id))
        .returning();
      if (removed) {
        await writeAudit(db, {
          actorUserId: admin.userId,
          action: "payment.bank_account.delete",
          entityType: "pricing_bank_account",
          entityId: removed.id,
          requestId: request.id,
          before: removed,
        });
      }
      reply.header("cache-control", "no-store");
      return { deleted: Boolean(removed) };
    },
  );
};
