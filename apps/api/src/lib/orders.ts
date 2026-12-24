import {
  documentRules,
  migrateDocument,
  orderGate,
  preflight,
  summarisePreflight,
  type PreflightIssue,
} from "@photobook/document";
import { defaultProductConfig, type ProductConfig } from "@photobook/projects";
import { PricingError, quote, type QuoteResult } from "@photobook/pricing";
import {
  allowedNextStatuses,
  checkTransition,
  expandQuoteForCopies,
  generateOrderCode,
  normalisePhone,
  parseOrderCode,
  paymentSummary,
  refundableMinor,
  type OrderStatus,
  type PaymentSummary,
  type ProductionStage,
} from "@photobook/orders";
import type { Database, Order, OrderSnapshot } from "@photobook/db";
import {
  auditLog,
  documents,
  guestSessions,
  orderConsents,
  orderPaymentReports,
  orderPayments,
  orderSnapshots,
  orderStatusEvents,
  orders,
  photoDerivatives,
  photos,
  pricingBankAccounts,
  projectProductConfigs,
  projects,
  siteSettings,
} from "@photobook/db/schema";
import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { createHash, timingSafeEqual } from "node:crypto";

import { publicWebUrl, writeAudit } from "./admin-security";
import { getEmailProvider } from "./email";
import { HttpError } from "./http";
import { combinationIsOfferable, loadPrintOfferState } from "./print-offers";
import type { resolveApiSession as ResolveApiSession } from "@photobook/auth";
import { loadActivePricing, listActiveBankAccounts, bankAccountDto } from "./pricing";
import { loadProject, type ProjectRow } from "./project-service";
import { requireStorage } from "./storage";

export interface OrderSettings {
  prefix: string;
  defaultPhoneCountry: string;
  maxCopies: number;
  statusEmailsEnabled: boolean;
  productionRequiresFullPayment: boolean;
  orderRetentionDays: number;
}

export const DEFAULT_ORDER_SETTINGS: OrderSettings = {
  prefix: "LUMA",
  defaultPhoneCountry: "ET",
  maxCopies: 5,
  statusEmailsEnabled: true,
  productionRequiresFullPayment: false,
  orderRetentionDays: 30,
};

export async function loadOrderSettings(db: Database): Promise<OrderSettings> {
  const [row] = await db
    .select({ value: siteSettings.value })
    .from(siteSettings)
    .where(eq(siteSettings.key, "orders"))
    .limit(1);
  const value = (row?.value ?? {}) as Partial<OrderSettings>;
  return {
    prefix:
      typeof value.prefix === "string" && /^[A-Z0-9]{2,12}$/i.test(value.prefix)
        ? value.prefix.toUpperCase()
        : DEFAULT_ORDER_SETTINGS.prefix,
    defaultPhoneCountry:
      typeof value.defaultPhoneCountry === "string" && value.defaultPhoneCountry.length === 2
        ? value.defaultPhoneCountry.toUpperCase()
        : DEFAULT_ORDER_SETTINGS.defaultPhoneCountry,
    maxCopies:
      Number.isInteger(value.maxCopies) &&
      (value.maxCopies ?? 0) >= 1 &&
      (value.maxCopies ?? 0) <= 20
        ? (value.maxCopies as number)
        : DEFAULT_ORDER_SETTINGS.maxCopies,
    statusEmailsEnabled:
      typeof value.statusEmailsEnabled === "boolean"
        ? value.statusEmailsEnabled
        : DEFAULT_ORDER_SETTINGS.statusEmailsEnabled,
    productionRequiresFullPayment:
      typeof value.productionRequiresFullPayment === "boolean"
        ? value.productionRequiresFullPayment
        : DEFAULT_ORDER_SETTINGS.productionRequiresFullPayment,
    orderRetentionDays:
      Number.isInteger(value.orderRetentionDays) && (value.orderRetentionDays ?? -1) >= 0
        ? (value.orderRetentionDays as number)
        : DEFAULT_ORDER_SETTINGS.orderRetentionDays,
  };
}

type ApiSession = Awaited<ReturnType<typeof ResolveApiSession>>;

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function timingSafeStringEqual(left: string, right: string): boolean {
  const a = Buffer.from(sha256(left), "hex");
  const b = Buffer.from(sha256(right), "hex");
  return timingSafeEqual(a, b);
}

function ownerScope(
  row: Pick<ProjectRow, "project">,
  session: ApiSession,
): { userId: string | null; guestSessionId: string | null } | null {
  const userId = session.kind === "user" ? session.userId : null;
  const guestSessionId = session.kind === "guest" ? session.guestSessionId : null;
  const ownerUserId = row.project.userId ?? null;
  const ownerGuestId = row.project.guestSessionId;
  if (userId && ownerUserId === userId) return { userId, guestSessionId: ownerGuestId };
  if (guestSessionId && ownerGuestId === guestSessionId) return { userId: null, guestSessionId };
  return null;
}

function orderBelongsToSession(
  order: { userId: string | null; guestSessionId: string | null; contactEmail?: string | null },
  claimedGuestUserId: string | null,
  session: ApiSession,
): boolean {
  if (session.kind === "user") {
    const emailClaim =
      Boolean(order.contactEmail) &&
      order.contactEmail!.trim().toLowerCase() === session.email.trim().toLowerCase();
    return order.userId === session.userId || claimedGuestUserId === session.userId || emailClaim;
  }
  if (session.kind === "guest") return order.guestSessionId === session.guestSessionId;
  return false;
}

function canSessionSeeProject(row: ProjectRow, session: ApiSession): boolean {
  if (session.kind === "user") {
    return row.project.userId === session.userId || row.guestUserId === session.userId;
  }
  if (session.kind === "guest") return row.project.guestSessionId === session.guestSessionId;
  return false;
}

export function bankAccountsForOrder(rows: Array<typeof pricingBankAccounts.$inferSelect>): Array<{
  id: string;
  bankName: string;
  accountName: string;
  accountNumber: string;
  branch: string;
  instructions: string;
  active: boolean;
  sortOrder: number;
}> {
  return rows.map((row) => bankAccountDto(row, false));
}

async function photoUrlsForProject(
  db: Database,
  projectId: string | null,
  onlyIds?: string[],
): Promise<Array<{ id: string; url: string }>> {
  if (!projectId || !process.env.S3_ENDPOINT) return [];
  const rows = await db
    .select({
      photoId: photos.id,
      bucket: photoDerivatives.bucket,
      key: photoDerivatives.objectKey,
      kind: photoDerivatives.kind,
    })
    .from(photos)
    .innerJoin(photoDerivatives, eq(photoDerivatives.photoId, photos.id))
    .where(
      and(
        eq(photos.projectId, projectId),
        onlyIds && onlyIds.length > 0 ? inArray(photos.id, onlyIds) : sql`true`,
      ),
    );
  const chosen = new Map<string, { bucket: string; key: string; rank: number }>();
  for (const row of rows) {
    const rank = row.kind === "preview" ? 2 : row.kind === "thumb" ? 1 : 0;
    if (!rank) continue;
    const existing = chosen.get(row.photoId);
    if (!existing || existing.rank < rank) {
      chosen.set(row.photoId, { bucket: row.bucket, key: row.key, rank });
    }
  }
  try {
    const storage = requireStorage();
    return await Promise.all(
      [...chosen.entries()].map(async ([id, info]) => ({
        id,
        url: await storage.signedGetUrl({
          bucket: info.bucket,
          key: info.key,
          expiresInSeconds: 600,
        }),
      })),
    );
  } catch {
    return [];
  }
}

export async function orderThumbnailUrl(
  db: Database,
  projectId: string | null,
): Promise<string | null> {
  const urls = await photoUrlsForProject(db, projectId);
  return urls[0]?.url ?? null;
}

function findDocumentPhotoIds(document: unknown): string[] {
  const ids = new Set<string>();
  const visit = (value: unknown): void => {
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
      return;
    }
    const record = value as Record<string, unknown>;
    if (typeof record.photoId === "string") ids.add(record.photoId);
    for (const child of Object.values(record)) visit(child);
  };
  visit(document);
  return [...ids];
}

function buildQuote(
  priceListDocument: Parameters<typeof quote>[1],
  config: ProductConfig,
  selections: {
    paperKey: string;
    bindingVariantKey: string;
    coverVariantKey: string;
    premiumBoard: boolean;
    extras: string[];
  },
): QuoteResult {
  try {
    return quote(
      {
        pageCount: config.pageCount,
        size: config.size,
        binding: config.binding,
        cover: config.cover,
        paperKey: selections.paperKey,
        bindingVariantKey: selections.bindingVariantKey,
        coverVariantKey: selections.coverVariantKey,
        premiumBoard: selections.premiumBoard,
        extras: selections.extras,
      },
      priceListDocument,
      priceListDocument.settings,
    );
  } catch (error) {
    if (error instanceof PricingError) {
      throw new HttpError(422, error.message, { code: error.code, issues: error.issues });
    }
    throw error;
  }
}

function projectConfig(row: ProjectRow): ProductConfig {
  const stored = row.config;
  if (stored) {
    return {
      size: stored.sizeKey,
      binding: stored.bindingKey,
      cover: stored.coverKey,
      pageCount: stored.pageCount,
    } as ProductConfig;
  }
  const candidate = row.project.productConfig as Partial<ProductConfig>;
  const fallback = defaultProductConfig();
  return {
    size: candidate.size ?? fallback.size,
    binding: candidate.binding ?? fallback.binding,
    cover: candidate.cover ?? fallback.cover,
    pageCount: candidate.pageCount ?? fallback.pageCount,
  };
}

async function paymentRows(db: Database, orderId: string) {
  return db
    .select()
    .from(orderPayments)
    .where(eq(orderPayments.orderId, orderId))
    .orderBy(asc(orderPayments.createdAt), asc(orderPayments.id));
}

function orderSummaryDto(order: Order, thumbnailUrl: string | null, summary: PaymentSummary) {
  return {
    id: order.id,
    code: order.code,
    projectId: order.projectId,
    projectTitle: order.projectTitle,
    thumbnailUrl,
    status: order.status as OrderStatus,
    productionStage: order.productionStage,
    createdAt: order.createdAt.toISOString(),
    updatedAt: order.updatedAt.toISOString(),
    currency: order.currency,
    totalMinor: order.totalMinor,
    copies: order.copies,
    paymentSummary: summary,
  };
}

function paymentLike(rows: Array<typeof orderPayments.$inferSelect>) {
  return rows.map((row) => ({
    kind: row.kind as "payment" | "refund",
    amountMinor: row.amountMinor,
    voidedAt: row.voidedAt,
  }));
}

async function orderPaymentSummary(
  db: Database,
  order: Order,
  settings: OrderSettings,
): Promise<PaymentSummary> {
  const rows = await paymentRows(db, order.id);
  return paymentSummary({
    totalMinor: order.totalMinor,
    depositPercent: order.depositPercent,
    payments: paymentLike(rows),
    requireFullPaymentBeforeProduction: settings.productionRequiresFullPayment,
  });
}

async function loadOrderEvents(db: Database, orderId: string) {
  return db
    .select()
    .from(orderStatusEvents)
    .where(eq(orderStatusEvents.orderId, orderId))
    .orderBy(asc(orderStatusEvents.createdAt), asc(orderStatusEvents.id));
}

function customerTimeline(events: Array<typeof orderStatusEvents.$inferSelect>) {
  return events
    .filter(
      (event) => !(event.fromStatus === event.toStatus && !(event.customerMessage ?? "").trim()),
    )
    .map((event) => ({
      id: event.id,
      status: event.toStatus as OrderStatus,
      createdAt: event.createdAt.toISOString(),
      message: event.customerMessage,
      productionStage: (event.customerMessage ?? "").trim() ? event.productionStage : null,
    }));
}

function adminEvents(events: Array<typeof orderStatusEvents.$inferSelect>) {
  return events.map((event) => ({
    id: event.id,
    fromStatus: event.fromStatus as OrderStatus | null,
    toStatus: event.toStatus as OrderStatus,
    actorType: event.actorType as "customer" | "admin" | "system",
    note: event.note,
    customerMessage: event.customerMessage,
    productionStage: event.productionStage,
    createdAt: event.createdAt.toISOString(),
  }));
}

async function pendingReportExists(db: Database, orderId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: orderPaymentReports.id })
    .from(orderPaymentReports)
    .where(and(eq(orderPaymentReports.orderId, orderId), eq(orderPaymentReports.status, "pending")))
    .limit(1);
  return Boolean(row);
}

export interface OrderContactInput {
  fullName: string;
  phone: string;
  email?: string | undefined;
  note?: string | undefined;
  deliveryPreference: "pickup" | "delivery";
}

export interface OrderConsentSettings {
  textVersion: string;
  privacyPageVersion: string;
  consentText: string;
}

export interface CreateOrderInput {
  projectId: string;
  documentRevision: number;
  expectedPriceListVersionId: string;
  expectedTotalMinor: number;
  selections: {
    paperKey: string;
    bindingVariantKey: string;
    coverVariantKey: string;
    premiumBoard: boolean;
    extras: string[];
    copies: number;
  };
  acknowledgedWarningIds: string[];
  contact: OrderContactInput;
  privacyConsent: { textVersion: string; privacyVersion: string };
}

export interface CreateOrderOptions {
  generateCode?: (prefix: string) => string;
}

async function loadOrderConsentSettings(db: Database): Promise<OrderConsentSettings> {
  const [row] = await db
    .select({ value: siteSettings.value })
    .from(siteSettings)
    .where(eq(siteSettings.key, "orderConsent"))
    .limit(1);
  const raw = (row?.value ?? {}) as Partial<OrderConsentSettings>;
  return {
    textVersion:
      typeof raw.textVersion === "string" && raw.textVersion.trim()
        ? raw.textVersion.trim()
        : "order-consent-v1",
    privacyPageVersion:
      typeof raw.privacyPageVersion === "string" && raw.privacyPageVersion.trim()
        ? raw.privacyPageVersion.trim()
        : "privacy-2026-11-30",
    consentText:
      typeof raw.consentText === "string" && raw.consentText.trim()
        ? raw.consentText.trim()
        : "I agree to the privacy policy and to Luma using these details to fulfil this order.",
  };
}

export async function createOrder(
  db: Database,
  session: ApiSession,
  input: CreateOrderInput,
  idempotencyKey: string,
  requestId: string,
  requestMeta: { ipHash?: string | undefined; userAgentSummary?: string | undefined } = {},
  options: CreateOrderOptions = {},
): Promise<{ order: Order; snapshot: OrderSnapshot; replayed: boolean }> {
  if (!idempotencyKey || idempotencyKey.length < 8 || idempotencyKey.length > 200) {
    throw new HttpError(400, "An Idempotency-Key header is required for checkout.");
  }
  const settings = await loadOrderSettings(db);
  const consentSettings = await loadOrderConsentSettings(db);
  if (
    input.privacyConsent.textVersion !== consentSettings.textVersion ||
    input.privacyConsent.privacyVersion !== consentSettings.privacyPageVersion
  ) {
    throw new HttpError(
      422,
      "The privacy consent wording changed. Reload checkout and review the current notice.",
      {
        code: "consent_version_mismatch",
        privacyConsent: {
          textVersion: consentSettings.textVersion,
          privacyPageVersion: consentSettings.privacyPageVersion,
          consentText: consentSettings.consentText,
        },
      },
    );
  }
  const row = await loadProject(db, input.projectId);
  if (!canSessionSeeProject(row, session)) throw new HttpError(404, "Project not found.");
  if (row.project.deletedAt) throw new HttpError(404, "Project not found.");
  const owner = ownerScope(row, session);
  if (!owner) throw new HttpError(404, "Project not found.");
  const scope = owner.userId ? `user:${owner.userId}` : `guest:${owner.guestSessionId}`;
  const hash = sha256(stableJson(input));

  const existing = await findOrderByIdempotency(db, scope, idempotencyKey);
  if (existing) {
    if (existing.order.idempotencyHash !== hash) {
      throw new HttpError(409, "That idempotency key was already used for a different checkout.", {
        code: "idempotency_conflict",
      });
    }
    const snapshot = await loadSnapshot(db, existing.order.id);
    return { order: existing.order, snapshot: snapshot!, replayed: true };
  }

  const normalizedPhone = (() => {
    try {
      return normalisePhone(input.contact.phone, settings.defaultPhoneCountry);
    } catch (error) {
      throw new HttpError(
        422,
        error instanceof Error ? error.message : "Enter a valid phone number.",
        {
          code: "invalid_phone",
        },
      );
    }
  })();
  if (input.selections.copies < 1 || input.selections.copies > settings.maxCopies) {
    throw new HttpError(422, `Choose between 1 and ${settings.maxCopies} copies.`, {
      code: "copies_out_of_range",
    });
  }
  const email = input.contact.email?.trim().toLowerCase() || null;

  let codeAttempts = 0;
  for (;;) {
    codeAttempts += 1;
    const candidateCode = options.generateCode
      ? options.generateCode(settings.prefix)
      : generateOrderCode({ prefix: settings.prefix });
    try {
      const result = await db.transaction(async (tx) => {
        const txDb = tx as unknown as Database;
        const [lockedProject] = await tx
          .select()
          .from(projects)
          .where(and(eq(projects.id, input.projectId), isNull(projects.deletedAt)))
          .limit(1)
          .for("update");
        if (!lockedProject) throw new HttpError(404, "Project not found.");
        if (lockedProject.orderLockId) {
          throw new HttpError(
            423,
            "This book has already been ordered. Duplicate it to make changes.",
            {
              code: "project_ordered",
            },
          );
        }
        const [projectConfigRow] = await tx
          .select()
          .from(projectProductConfigs)
          .where(eq(projectProductConfigs.projectId, input.projectId))
          .limit(1);
        const [documentRow] = await tx
          .select()
          .from(documents)
          .where(eq(documents.projectId, input.projectId))
          .limit(1)
          .for("update");
        if (!documentRow) {
          throw new HttpError(422, "Save the design before placing an order.", {
            code: "document_not_saved",
          });
        }
        if (documentRow.revision !== input.documentRevision) {
          throw new HttpError(
            409,
            "The book changed in another tab. Return to the editor and save again.",
            {
              code: "document_changed",
              currentRevision: documentRow.revision,
            },
          );
        }
        let document;
        try {
          document = migrateDocument(documentRow.document);
        } catch {
          throw new HttpError(422, "The saved document could not be checked.", {
            code: "document_invalid",
          });
        }
        const issues: PreflightIssue[] = preflight(document, documentRules());
        const gate = orderGate(issues, {
          acknowledgedWarningIds: input.acknowledgedWarningIds,
        });
        if (gate.blockers.length > 0) {
          throw new HttpError(422, "Fix the blocking pre-flight issues before ordering.", {
            code: "preflight_blocked",
            summary: summarisePreflight(issues),
            blockers: gate.blockers,
          });
        }
        if (!gate.allowed) {
          throw new HttpError(
            422,
            "Review and acknowledge the pre-flight warnings before ordering.",
            {
              code: "preflight_warnings_required",
              warnings: gate.warnings,
            },
          );
        }

        const config = projectConfig({
          project: lockedProject,
          template: row.template,
          config: projectConfigRow ?? null,
          guestUserId: row.guestUserId,
          ownerEmail: row.ownerEmail,
        });
        const offerState = await loadPrintOfferState(txDb);
        const offer = combinationIsOfferable(config, offerState.rules, offerState.combinations);
        if (!offer.ok) {
          throw new HttpError(422, offer.reason, { code: "combination_not_offerable" });
        }
        const active = await loadActivePricing(txDb);
        const baseQuote = buildQuote(active.version.document, config, input.selections);
        const expanded = expandQuoteForCopies(
          baseQuote,
          input.selections.copies,
          active.version.document.settings.depositPercent,
        );
        if (
          active.version.id !== input.expectedPriceListVersionId ||
          expanded.totalMinor !== input.expectedTotalMinor
        ) {
          throw new HttpError(
            409,
            "The price has been updated. Review the new total and place the order again.",
            {
              code: "price_changed",
              priceListVersionId: active.version.id,
              priceListVersion: active.version.version,
              quote: expanded,
              currency: expanded.currency,
            },
          );
        }

        const [existingActive] = await tx
          .select({ id: orders.id })
          .from(orders)
          .where(and(eq(orders.projectId, input.projectId), sql`${orders.status} <> 'cancelled'`))
          .limit(1);
        if (existingActive) {
          throw new HttpError(
            423,
            "This book has already been ordered. Duplicate it to make changes.",
            {
              code: "project_ordered",
            },
          );
        }
        const [codeCollision] = await tx
          .select({ id: orders.id })
          .from(orders)
          .where(sql`lower(${orders.code}) = lower(${candidateCode})`)
          .limit(1);
        if (codeCollision) throw new OrderCodeCollision();

        const now = new Date();
        const [created] = await tx
          .insert(orders)
          .values({
            code: candidateCode,
            projectId: input.projectId,
            userId: owner.userId ?? row.guestUserId,
            guestSessionId: owner.guestSessionId,
            status: "awaiting_payment",
            revision: 1,
            currency: expanded.currency,
            priceListVersionId: active.version.id,
            priceListVersion: active.version.version,
            selections: {
              ...expanded.selections,
              copies: input.selections.copies,
            },
            quote: expanded as unknown as Record<string, unknown>,
            copies: input.selections.copies,
            subtotalMinor: expanded.subtotalMinor,
            roundingMinor: expanded.roundingMinor,
            totalMinor: expanded.totalMinor,
            depositMinor: expanded.depositMinor,
            balanceMinor: expanded.balanceMinor,
            depositPercent: expanded.depositPercent,
            balancePercent: expanded.balancePercent,
            acknowledgedWarnings: gate.acknowledgedWarnings.map((issue) => ({
              id: issue.id,
              code: issue.code,
              message: issue.message,
            })),
            contactName: input.contact.fullName.trim(),
            contactPhone: normalizedPhone,
            contactEmail: email,
            contactNote: input.contact.note?.trim() ?? "",
            deliveryPreference: input.contact.deliveryPreference,
            projectTitle: lockedProject.title,
            documentRevision: documentRow.revision,
            idempotencyScope: scope,
            idempotencyKey,
            idempotencyHash: hash,
            createdAt: now,
            updatedAt: now,
          })
          .returning();
        if (!created) throw new HttpError(500, "Could not create the order.");

        const photoIds = findDocumentPhotoIds(document);
        const [snapshot] = await tx
          .insert(orderSnapshots)
          .values({
            orderId: created.id,
            document: document as unknown as Record<string, unknown>,
            productConfig: config as unknown as Record<string, unknown>,
            sizeSnapshot: offer.sizeSnapshot,
            productionSnapshot: offer.productionSnapshot,
            assets: { photoIds },
            photoIds,
            quoteLines: expanded.lines,
            acknowledgedWarnings: created.acknowledgedWarnings,
            createdAt: now,
          })
          .returning();
        await tx.insert(orderConsents).values({
          orderId: created.id,
          textVersion: consentSettings.textVersion,
          privacyPageVersion: consentSettings.privacyPageVersion,
          consentText: consentSettings.consentText,
          ipHash: requestMeta.ipHash ?? null,
          userAgentSummary: (requestMeta.userAgentSummary ?? "").slice(0, 300),
          shownAt: now,
          recordedAt: now,
        });
        await tx.insert(orderStatusEvents).values({
          orderId: created.id,
          fromStatus: null,
          toStatus: "awaiting_payment",
          actorType: "system",
          actorUserId: owner.userId ?? null,
          customerMessage: "Order received. We will confirm your payment next.",
          createdAt: now,
        });
        const [updated] = await tx
          .update(projects)
          .set({
            orderLockId: created.id,
            updatedAt: now,
            lastEditedAt: lockedProject.lastEditedAt,
          })
          .where(eq(projects.id, input.projectId))
          .returning({ id: projects.id });
        if (!updated) throw new HttpError(500, "Could not lock the ordered project.");

        await writeAudit(txDb, {
          actorUserId: owner.userId ?? null,
          action: "order.create",
          entityType: "order",
          entityId: created.id,
          requestId,
          metadata: {
            code: created.code,
            projectId: input.projectId,
            totalMinor: created.totalMinor,
            copies: created.copies,
            priceListVersion: created.priceListVersion,
            guest: Boolean(owner.guestSessionId && !owner.userId),
          },
        });
        return { order: created, snapshot: snapshot! };
      });
      await sendOrderConfirmationEmail(db, result.order).catch(() => undefined);
      await sendOwnerOrderNotification(db, "new_order", result.order).catch(() => undefined);
      return { ...result, replayed: false };
    } catch (error) {
      if (
        error instanceof HttpError &&
        error.statusCode === 423 &&
        error.details?.code === "project_ordered"
      ) {
        const replay = await findOrderByIdempotency(db, scope, idempotencyKey);
        if (replay) {
          if (replay.order.idempotencyHash !== hash) {
            throw new HttpError(
              409,
              "That idempotency key was already used for a different checkout.",
              { code: "idempotency_conflict" },
            );
          }
          return {
            order: replay.order,
            snapshot: (await loadSnapshot(db, replay.order.id))!,
            replayed: true,
          };
        }
      }
      if (error instanceof OrderCodeCollision || isUniqueOrderCodeError(error)) {
        if (codeAttempts >= 8) throw new HttpError(503, "Could not allocate a unique order code.");
        continue;
      }
      if (isUniqueIdempotencyError(error)) {
        const replay = await findOrderByIdempotency(db, scope, idempotencyKey);
        if (replay) {
          if (replay.order.idempotencyHash !== hash) {
            throw new HttpError(
              409,
              "That idempotency key was already used for a different checkout.",
              {
                code: "idempotency_conflict",
              },
            );
          }
          return {
            order: replay.order,
            snapshot: (await loadSnapshot(db, replay.order.id))!,
            replayed: true,
          };
        }
      }
      throw error;
    }
  }
}

class OrderCodeCollision extends Error {}
function isUniqueOrderCodeError(error: unknown): boolean {
  const text =
    error instanceof Error
      ? `${error.message} ${(error as { cause?: { message?: string } }).cause?.message ?? ""}`
      : "";
  return /orders_code/i.test(text);
}
function isUniqueIdempotencyError(error: unknown): boolean {
  const text =
    error instanceof Error
      ? `${error.message} ${(error as { cause?: { message?: string } }).cause?.message ?? ""}`
      : "";
  return /orders_idempotency_unique/i.test(text);
}

function stableJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`)
    .join(",")}}`;
}

async function findOrderByIdempotency(db: Database, scope: string, key: string) {
  const [row] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.idempotencyScope, scope), eq(orders.idempotencyKey, key)))
    .limit(1);
  return row ? { order: row } : null;
}

async function loadSnapshot(db: Database, orderId: string): Promise<OrderSnapshot | null> {
  const [row] = await db
    .select()
    .from(orderSnapshots)
    .where(eq(orderSnapshots.orderId, orderId))
    .limit(1);
  return row ?? null;
}

export async function listOrdersForSession(db: Database, session: ApiSession) {
  if (session.kind !== "user") return [];
  const settings = await loadOrderSettings(db);
  const rows = await db
    .select({ order: orders, claimedUserId: guestSessions.userId })
    .from(orders)
    .leftJoin(guestSessions, eq(orders.guestSessionId, guestSessions.id))
    .where(
      or(
        eq(orders.userId, session.userId),
        eq(guestSessions.userId, session.userId),
        sql`lower(${orders.contactEmail}) = lower(${session.email})`,
      ),
    )
    .orderBy(desc(orders.createdAt), desc(orders.id));
  return Promise.all(
    rows.map(async (row) => {
      const summary = await orderPaymentSummary(db, row.order, settings);
      return orderSummaryDto(row.order, await orderThumbnailUrl(db, row.order.projectId), summary);
    }),
  );
}

async function findVisibleOrder(
  db: Database,
  codeInput: string,
  session: ApiSession,
  settings: OrderSettings,
) {
  let canonical: string;
  try {
    canonical = parseOrderCode(codeInput, settings.prefix);
  } catch {
    return null;
  }
  const [row] = await db
    .select({ order: orders, claimedUserId: guestSessions.userId })
    .from(orders)
    .leftJoin(guestSessions, eq(orders.guestSessionId, guestSessions.id))
    .where(eq(orders.code, canonical))
    .limit(1);
  if (!row) return null;
  if (!orderBelongsToSession(row.order, row.claimedUserId, session)) return null;
  return row.order;
}

export async function getOrderDetailForSession(
  db: Database,
  codeInput: string,
  session: ApiSession,
) {
  const settings = await loadOrderSettings(db);
  const order = await findVisibleOrder(db, codeInput, session, settings);
  if (!order) throw new HttpError(404, "Order not found.");
  return buildOrderDetail(db, order, settings);
}

export async function buildOrderDetail(db: Database, order: Order, settings?: OrderSettings) {
  const resolvedSettings = settings ?? (await loadOrderSettings(db));
  const [summary, events, snapshot, banks, pending, thumbnailUrl] = await Promise.all([
    orderPaymentSummary(db, order, resolvedSettings),
    loadOrderEvents(db, order.id),
    loadSnapshot(db, order.id),
    listActiveBankAccounts(db),
    pendingReportExists(db, order.id),
    orderThumbnailUrl(db, order.projectId),
  ]);
  const snapshotRecord = snapshot?.document as unknown as Record<string, unknown> | undefined;
  const photoUrls = snapshot
    ? await photoUrlsForProject(db, order.projectId, snapshot.photoIds)
    : [];
  const quote = order.quote as {
    lines?: unknown[];
    warnings?: unknown[];
  };
  return {
    ...orderSummaryDto(order, thumbnailUrl, summary),
    revision: order.revision,
    priceListVersionId: order.priceListVersionId,
    priceListVersion: order.priceListVersion,
    depositPercent: order.depositPercent,
    balancePercent: order.balancePercent,
    subtotalMinor: order.subtotalMinor,
    roundingMinor: order.roundingMinor,
    depositMinor: order.depositMinor,
    balanceMinor: order.balanceMinor,
    quoteLines: (quote.lines ?? snapshot?.quoteLines ?? []) as Array<{
      code: "paper" | "binding" | "cover" | "premium_board" | "extra";
      key: string;
      label: string;
      quantity: number;
      unitMinor: number;
      amountMinor: number;
      basis: string;
    }>,
    selections: {
      ...(order.selections as {
        paperKey: string;
        bindingVariantKey: string;
        coverVariantKey: string;
        premiumBoard: boolean;
        extras: string[];
      }),
      copies: order.copies,
    },
    acknowledgedWarnings: order.acknowledgedWarnings,
    contact: {
      fullName: order.contactName,
      phone: order.contactPhone,
      email: order.contactEmail,
      note: order.contactNote,
      deliveryPreference: order.deliveryPreference as "pickup" | "delivery",
    },
    timeline: customerTimeline(events),
    bankAccounts: bankAccountsForOrder(banks),
    pendingPaymentReport: pending,
    preview: snapshotRecord
      ? {
          document: snapshotRecord,
          revision: order.documentRevision,
          photos: photoUrls,
        }
      : null,
  };
}

export async function cancelOrderByCustomer(
  db: Database,
  codeInput: string,
  session: ApiSession,
  reason?: string,
): Promise<{ order: Order }> {
  const settings = await loadOrderSettings(db);
  const visible = await findVisibleOrder(db, codeInput, session, settings);
  if (!visible) throw new HttpError(404, "Order not found.");
  const result = await db.transaction(async (tx) => {
    const txDb = tx as unknown as Database;
    const [locked] = await tx
      .select()
      .from(orders)
      .where(eq(orders.id, visible.id))
      .limit(1)
      .for("update");
    if (!locked) throw new HttpError(404, "Order not found.");
    if (locked.status !== "awaiting_payment") {
      throw new HttpError(
        409,
        "Only orders awaiting payment can be cancelled online. Contact the studio for help.",
      );
    }
    const now = new Date();
    const [updated] = await tx
      .update(orders)
      .set({
        status: "cancelled",
        revision: locked.revision + 1,
        cancelledAt: now,
        updatedAt: now,
      })
      .where(eq(orders.id, locked.id))
      .returning();
    await tx.insert(orderStatusEvents).values({
      orderId: locked.id,
      fromStatus: locked.status,
      toStatus: "cancelled",
      actorType: "customer",
      actorUserId: session.kind === "user" ? session.userId : null,
      note: reason?.trim() || "Cancelled by customer",
      customerMessage: "You cancelled this order. The project can be edited again.",
      createdAt: now,
    });
    if (locked.projectId) {
      await tx
        .update(projects)
        .set({ orderLockId: null, updatedAt: now })
        .where(and(eq(projects.id, locked.projectId), eq(projects.orderLockId, locked.id)));
    }
    await writeAudit(txDb, {
      actorUserId: session.kind === "user" ? session.userId : null,
      action: "order.cancel.customer",
      entityType: "order",
      entityId: locked.id,
      metadata: { code: locked.code, reason: reason?.trim() || "customer_cancelled" },
    });
    return { order: updated! };
  });
  if (result.order.contactEmail) {
    await sendOrderStatusEmail(db, result.order, "cancelled").catch(() => undefined);
  }
  return result;
}

export async function submitPaymentReport(
  db: Database,
  codeInput: string,
  phoneInput: string,
  input: { bankName: string; reference: string },
  options: { session?: ApiSession | undefined; bypassPhone?: boolean } = {},
) {
  const settings = await loadOrderSettings(db);
  let order: Order | null = null;
  if (options.bypassPhone && options.session) {
    order = await findVisibleOrder(db, codeInput, options.session, settings);
  } else {
    let canonical: string;
    try {
      canonical = parseOrderCode(codeInput, settings.prefix);
    } catch {
      throw new HttpError(404, "We could not find an order with those details.");
    }
    const normalized = (() => {
      try {
        return normalisePhone(phoneInput, settings.defaultPhoneCountry);
      } catch {
        throw new HttpError(404, "We could not find an order with those details.");
      }
    })();
    const [row] = await db.select().from(orders).where(eq(orders.code, canonical)).limit(1);
    if (!row || !timingSafeStringEqual(row.contactPhone, normalized)) {
      throw new HttpError(404, "We could not find an order with those details.");
    }
    order = row;
  }
  if (!order) throw new HttpError(404, "Order not found.");
  if (order.status !== "awaiting_payment") {
    throw new HttpError(409, "This order is no longer awaiting payment.");
  }
  try {
    const [report] = await db
      .insert(orderPaymentReports)
      .values({ orderId: order.id, bankName: input.bankName, reference: input.reference })
      .returning();
    await writeAudit(db, {
      actorUserId: options.session?.kind === "user" ? options.session.userId : null,
      action: "order.payment_report.submit",
      entityType: "order",
      entityId: order.id,
      metadata: { reportId: report!.id, code: order.code, bankName: input.bankName },
    });
    await sendOwnerOrderNotification(db, "payment_report", order).catch(() => undefined);
    return { id: report!.id, status: "pending" as const };
  } catch (error) {
    const text =
      error instanceof Error
        ? `${error.message} ${(error as { cause?: { message?: string } }).cause?.message ?? ""}`
        : "";
    if (/order_payment_reports_one_pending/i.test(text)) {
      throw new HttpError(409, "You already have a payment report waiting for review.");
    }
    throw error;
  }
}

export async function trackOrderPublic(
  db: Database,
  input: { code: string; phone: string },
): Promise<{
  order: {
    code: string;
    status: OrderStatus;
    productionStage: string | null;
    firstNameInitial: string;
    createdAt: string;
    currency: string;
    totalMinor: number;
    paymentSummary: PaymentSummary;
    timeline: Array<{
      id: string;
      status: OrderStatus;
      createdAt: string;
      message: string | null;
      productionStage: string | null;
    }>;
    bankAccounts: ReturnType<typeof bankAccountsForOrder>;
    pendingPaymentReport: boolean;
  };
}> {
  const settings = await loadOrderSettings(db);
  const started = Date.now();
  const notFound = () => new HttpError(404, "We could not find an order with those details.");
  let canonical: string;
  try {
    canonical = parseOrderCode(input.code, settings.prefix);
  } catch {
    // Perform the same hashing work so malformed and unknown codes look alike.
    timingSafeStringEqual("nope", "nope");
    pauseUntil(started, 18);
    throw notFound();
  }
  let normalized: string | null = null;
  try {
    normalized = normalisePhone(input.phone, settings.defaultPhoneCountry);
  } catch {
    normalized = null;
  }
  const [row] = await db.select().from(orders).where(eq(orders.code, canonical)).limit(1);
  const matched =
    Boolean(row && normalized) && timingSafeStringEqual(row!.contactPhone, normalized!);
  if (!row || !matched) {
    pauseUntil(started, 18);
    throw notFound();
  }
  const [summary, events, banks, pending] = await Promise.all([
    orderPaymentSummary(db, row, settings),
    loadOrderEvents(db, row.id),
    listActiveBankAccounts(db),
    pendingReportExists(db, row.id),
  ]);
  const initial = row.contactName.trim().charAt(0).toUpperCase() || "C";
  pauseUntil(started, 18);
  return {
    order: {
      code: row.code,
      status: row.status as OrderStatus,
      productionStage: row.productionStage,
      firstNameInitial: initial,
      createdAt: row.createdAt.toISOString(),
      currency: row.currency,
      totalMinor: row.totalMinor,
      paymentSummary: summary,
      timeline: customerTimeline(events),
      bankAccounts: bankAccountsForOrder(banks),
      pendingPaymentReport: pending,
    },
  };
}

function pauseUntil(started: number, minimumMs: number): void {
  const remaining = minimumMs - (Date.now() - started);
  if (remaining > 0) {
    const until = Date.now() + remaining;
    while (Date.now() < until) {
      // Deliberately short fixed anti-enumeration delay; avoids timers in pure service tests.
    }
  }
}

export async function orderConfig(db: Database, session: ApiSession) {
  const settings = await loadOrderSettings(db);
  const consent = await loadOrderConsentSettings(db);
  let lastContact: {
    fullName: string;
    phone: string;
    email: string | null;
    deliveryPreference: "pickup" | "delivery";
  } | null = null;
  if (session.kind === "user") {
    const [last] = await db
      .select()
      .from(orders)
      .where(eq(orders.userId, session.userId))
      .orderBy(desc(orders.createdAt), desc(orders.id))
      .limit(1);
    if (last) {
      lastContact = {
        fullName: last.contactName,
        phone: last.contactPhone,
        email: last.contactEmail,
        deliveryPreference: last.deliveryPreference as "pickup" | "delivery",
      };
    }
  }
  return {
    defaultPhoneCountry: settings.defaultPhoneCountry,
    maxCopies: settings.maxCopies,
    orderPrefix: settings.prefix,
    consent: {
      textVersion: consent.textVersion,
      privacyPageVersion: consent.privacyPageVersion,
      consentText: consent.consentText,
      privacyUrl: "/legal/privacy",
    },
    lastContact,
  };
}

/* -------------------------------------------------------------------------- */
/* Internal admin operations (no admin screens in Stage B)                    */
/* -------------------------------------------------------------------------- */

export async function listOrdersAdmin(
  db: Database,
  query: { status?: OrderStatus | undefined; limit: number },
) {
  const settings = await loadOrderSettings(db);
  const rows = await db
    .select()
    .from(orders)
    .where(query.status ? eq(orders.status, query.status) : sql`true`)
    .orderBy(desc(orders.createdAt), desc(orders.id))
    .limit(query.limit);
  return Promise.all(
    rows.map(async (order) =>
      orderSummaryDto(
        order,
        await orderThumbnailUrl(db, order.projectId),
        await orderPaymentSummary(db, order, settings),
      ),
    ),
  );
}

export async function getOrderAdminDetail(db: Database, orderId: string) {
  const settings = await loadOrderSettings(db);
  const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!order) throw new HttpError(404, "Order not found.");
  const detail = await buildOrderDetail(db, order, settings);
  const [payments, reports, events, snapshot, summary, audit, consentRows] = await Promise.all([
    paymentRows(db, order.id),
    db
      .select()
      .from(orderPaymentReports)
      .where(eq(orderPaymentReports.orderId, order.id))
      .orderBy(desc(orderPaymentReports.createdAt)),
    loadOrderEvents(db, order.id),
    loadSnapshot(db, order.id),
    orderPaymentSummary(db, order, settings),
    db
      .select({ id: auditLog.id, action: auditLog.action, createdAt: auditLog.createdAt })
      .from(auditLog)
      .where(and(eq(auditLog.entityType, "order"), eq(auditLog.entityId, order.id)))
      .orderBy(desc(auditLog.createdAt))
      .limit(100),
    db.select().from(orderConsents).where(eq(orderConsents.orderId, order.id)).limit(1),
  ]);
  const consent = consentRows[0];
  return {
    ...detail,
    payments: payments.map((payment) => ({
      id: payment.id,
      kind: payment.kind as "payment" | "refund",
      amountMinor: payment.amountMinor,
      bankName: payment.bankName,
      bankAccountId: payment.bankAccountId,
      reference: payment.reference,
      transactionId: payment.transactionId,
      receivedAt: payment.receivedAt.toISOString(),
      note: payment.note,
      recordedBy: payment.recordedBy,
      voidedAt: payment.voidedAt?.toISOString() ?? null,
      voidReason: payment.voidReason,
      createdAt: payment.createdAt.toISOString(),
    })),
    paymentReports: reports.map((report) => ({
      id: report.id,
      bankName: report.bankName,
      reference: report.reference,
      status: report.status,
      createdAt: report.createdAt.toISOString(),
    })),
    events: adminEvents(events),
    statusMeta: {
      allowedTransitions: [...allowedNextStatuses(order.status as OrderStatus)],
      canMoveToInProgress: summary.canStartProduction,
    },
    snapshotMeta: snapshot
      ? { photoCount: snapshot.photoIds.length, createdAt: snapshot.createdAt.toISOString() }
      : null,
    audit: audit.map((row) => ({
      id: row.id,
      action: row.action,
      createdAt: row.createdAt.toISOString(),
    })),
    consent: consent
      ? {
          textVersion: consent.textVersion,
          privacyPageVersion: consent.privacyPageVersion,
          consentText: consent.consentText,
          shownAt: consent.shownAt.toISOString(),
          recordedAt: consent.recordedAt.toISOString(),
          userAgentSummary: consent.userAgentSummary,
          ipHash: consent.ipHash,
        }
      : null,
  };
}

export async function transitionOrderAdmin(
  db: Database,
  orderId: string,
  input: {
    status: OrderStatus;
    revision: number;
    reason?: string | undefined;
    note?: string | undefined;
    customerMessage?: string | undefined;
    productionStage?: ProductionStage | null | undefined;
    reopen: boolean;
  },
  actor: { userId: string; requestId: string },
) {
  const settings = await loadOrderSettings(db);
  const updated = await db.transaction(async (tx) => {
    const txDb = tx as unknown as Database;
    const [order] = await tx
      .select()
      .from(orders)
      .where(eq(orders.id, orderId))
      .limit(1)
      .for("update");
    if (!order) throw new HttpError(404, "Order not found.");
    if (order.revision !== input.revision) {
      throw new HttpError(409, "This order changed elsewhere. Reload it and try again.", {
        code: "revision_conflict",
        currentRevision: order.revision,
      });
    }
    if (input.reopen && (!input.reason || input.reason.trim().length === 0)) {
      throw new HttpError(422, "A reason is required to reopen a closed order.", {
        code: "reason_required",
      });
    }
    const stageOnly =
      input.status === order.status &&
      order.status === "in_progress" &&
      input.productionStage !== undefined &&
      input.productionStage !== order.productionStage &&
      !input.reopen;
    if (!stageOnly) {
      const transition = checkTransition({
        from: order.status as OrderStatus,
        to: input.status,
        reopen: input.reopen,
        reason: input.reason,
      });
      if (!transition.allowed) {
        throw new HttpError(409, transition.reason ?? "That status change is not allowed.", {
          code: "invalid_transition",
        });
      }
    }
    if (input.status === "in_progress") {
      const payments = await paymentRows(txDb, order.id);
      const summary = paymentSummary({
        totalMinor: order.totalMinor,
        depositPercent: order.depositPercent,
        payments: paymentLike(payments),
        requireFullPaymentBeforeProduction: settings.productionRequiresFullPayment,
      });
      if (!summary.canStartProduction) {
        throw new HttpError(409, "The required deposit or payment has not been received yet.", {
          code: "payment_required",
          paymentSummary: summary,
        });
      }
    }
    if (input.productionStage && input.status !== "in_progress") {
      throw new HttpError(422, "Production stage can only be set while the order is in progress.");
    }
    const now = new Date();
    const [changed] = await tx
      .update(orders)
      .set({
        status: input.status,
        revision: order.revision + 1,
        updatedAt: now,
        productionStage:
          input.productionStage !== undefined ? input.productionStage : order.productionStage,
        completedAt: input.status === "completed" ? now : order.completedAt,
        cancelledAt: input.status === "cancelled" ? now : order.cancelledAt,
      })
      .where(eq(orders.id, order.id))
      .returning();
    await tx.insert(orderStatusEvents).values({
      orderId: order.id,
      fromStatus: order.status,
      toStatus: input.status,
      actorType: "admin",
      actorUserId: actor.userId,
      note: input.note?.trim() || input.reason?.trim() || null,
      customerMessage: input.customerMessage?.trim() || null,
      productionStage: input.productionStage ?? order.productionStage,
      reopened: input.reopen,
      createdAt: now,
    });
    if (order.projectId) {
      if (input.status === "cancelled") {
        await tx
          .update(projects)
          .set({ orderLockId: null, updatedAt: now })
          .where(and(eq(projects.id, order.projectId), eq(projects.orderLockId, order.id)));
      } else if (input.reopen && order.status === "cancelled") {
        const [active] = await tx
          .select({ id: orders.id })
          .from(orders)
          .where(
            and(
              eq(orders.projectId, order.projectId),
              sql`${orders.status} <> 'cancelled'`,
              sql`${orders.id} <> ${order.id}`,
            ),
          )
          .limit(1);
        if (active) {
          throw new HttpError(409, "Another active order exists for this project.", {
            code: "project_ordered_elsewhere",
          });
        }
        await tx
          .update(projects)
          .set({ orderLockId: order.id, updatedAt: now })
          .where(eq(projects.id, order.projectId));
      }
    }
    await writeAudit(txDb, {
      actorUserId: actor.userId,
      action: stageOnly ? "order.production_stage.change" : "order.status.change",
      entityType: "order",
      entityId: order.id,
      requestId: actor.requestId,
      before: { status: order.status, productionStage: order.productionStage },
      after: { status: input.status, productionStage: input.productionStage },
      metadata: {
        code: order.code,
        reason: input.reason ?? null,
        reopened: input.reopen,
      },
    });
    return changed!;
  });
  if (settings.statusEmailsEnabled) {
    await sendOrderStatusEmail(db, updated, input.status, input.customerMessage).catch(
      () => undefined,
    );
  }
  return updated;
}

export async function recordOrderPaymentAdmin(
  db: Database,
  orderId: string,
  input: {
    amountMinor: number;
    bankAccountId?: string | undefined;
    bankName?: string | undefined;
    reference?: string | undefined;
    transactionId?: string | undefined;
    receivedAt?: string | undefined;
    note?: string | undefined;
  },
  actor: { userId: string; requestId: string },
) {
  const result = await db.transaction(async (tx) => {
    const txDb = tx as unknown as Database;
    const [order] = await tx
      .select()
      .from(orders)
      .where(eq(orders.id, orderId))
      .limit(1)
      .for("update");
    if (!order) throw new HttpError(404, "Order not found.");
    if (order.status === "cancelled") {
      throw new HttpError(409, "Payments cannot be recorded against a cancelled order.");
    }
    let bankName = input.bankName?.trim() || null;
    if (input.bankAccountId) {
      const [bank] = await tx
        .select()
        .from(pricingBankAccounts)
        .where(eq(pricingBankAccounts.id, input.bankAccountId))
        .limit(1);
      if (!bank) throw new HttpError(404, "Bank account not found.");
      bankName = bank.bankName;
    }
    if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) {
      throw new HttpError(422, "Payment amount must be a positive integer in santim.");
    }
    const receivedAt = input.receivedAt ? new Date(input.receivedAt) : new Date();
    if (Number.isNaN(receivedAt.getTime())) throw new HttpError(422, "Received date is invalid.");
    const [payment] = await tx
      .insert(orderPayments)
      .values({
        orderId: order.id,
        kind: "payment",
        amountMinor: input.amountMinor,
        bankAccountId: input.bankAccountId ?? null,
        bankName,
        reference: input.reference?.trim() || null,
        transactionId: input.transactionId?.trim() || null,
        receivedAt,
        note: input.note?.trim() ?? "",
        recordedBy: actor.userId,
      })
      .returning();
    const payments = await paymentRows(txDb, order.id);
    const settings = await loadOrderSettings(txDb);
    const summary = paymentSummary({
      totalMinor: order.totalMinor,
      depositPercent: order.depositPercent,
      payments: paymentLike(payments),
      requireFullPaymentBeforeProduction: settings.productionRequiresFullPayment,
    });
    await writeAudit(txDb, {
      actorUserId: actor.userId,
      action: "order.payment.record",
      entityType: "order",
      entityId: order.id,
      requestId: actor.requestId,
      metadata: {
        code: order.code,
        paymentId: payment!.id,
        amountMinor: payment!.amountMinor,
        bankName,
        netPaidMinor: summary.netPaidMinor,
      },
    });
    return {
      payment: payment!,
      summary,
      suggestsMarkPaymentReceived:
        order.status === "awaiting_payment" && summary.netPaidMinor >= summary.depositMinor,
    };
  });
  return {
    paymentId: result.payment.id,
    summary: result.summary,
    suggestsMarkPaymentReceived: result.suggestsMarkPaymentReceived,
  };
}

export async function voidOrderPaymentAdmin(
  db: Database,
  orderId: string,
  paymentId: string,
  reason: string,
  actor: { userId: string; requestId: string },
) {
  if (!reason.trim()) throw new HttpError(422, "A reason is required to void a payment.");
  const updated = await db.transaction(async (tx) => {
    const txDb = tx as unknown as Database;
    const [order] = await tx
      .select()
      .from(orders)
      .where(eq(orders.id, orderId))
      .limit(1)
      .for("update");
    if (!order) throw new HttpError(404, "Order not found.");
    const [payment] = await tx
      .select()
      .from(orderPayments)
      .where(and(eq(orderPayments.id, paymentId), eq(orderPayments.orderId, orderId)))
      .limit(1);
    if (!payment) throw new HttpError(404, "Payment not found.");
    if (payment.voidedAt) throw new HttpError(409, "That payment is already voided.");
    const now = new Date();
    await tx
      .update(orderPayments)
      .set({ voidedAt: now, voidReason: reason.trim(), voidedBy: actor.userId })
      .where(eq(orderPayments.id, paymentId));
    await writeAudit(txDb, {
      actorUserId: actor.userId,
      action: "order.payment.void",
      entityType: "order",
      entityId: orderId,
      requestId: actor.requestId,
      metadata: {
        code: order.code,
        paymentId,
        reason: reason.trim(),
        amountMinor: payment.amountMinor,
      },
    });
    return true;
  });
  return { voided: updated };
}

export async function recordOrderRefundAdmin(
  db: Database,
  orderId: string,
  input: {
    amountMinor: number;
    method: string;
    reference?: string | undefined;
    note?: string | undefined;
  },
  actor: { userId: string; requestId: string },
) {
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Database;
    const [order] = await tx
      .select()
      .from(orders)
      .where(eq(orders.id, orderId))
      .limit(1)
      .for("update");
    if (!order) throw new HttpError(404, "Order not found.");
    if (order.status !== "cancelled") {
      throw new HttpError(409, "Refund records can only be added to a cancelled order.");
    }
    const rows = await paymentRows(txDb, order.id);
    const refundable = refundableMinor({
      totalMinor: order.totalMinor,
      paymentRows: paymentLike(rows),
    });
    if (input.amountMinor > refundable) {
      throw new HttpError(422, `The refundable amount is ${refundable} santim.`, {
        code: "refund_exceeds_paid",
        refundableMinor: refundable,
      });
    }
    const [refund] = await tx
      .insert(orderPayments)
      .values({
        orderId: order.id,
        kind: "refund",
        amountMinor: input.amountMinor,
        bankName: input.method.trim(),
        reference: input.reference?.trim() || null,
        receivedAt: new Date(),
        note: input.note?.trim() ?? "",
        recordedBy: actor.userId,
      })
      .returning();
    await writeAudit(txDb, {
      actorUserId: actor.userId,
      action: "order.refund.record",
      entityType: "order",
      entityId: order.id,
      requestId: actor.requestId,
      metadata: {
        code: order.code,
        refundId: refund!.id,
        amountMinor: refund!.amountMinor,
        method: input.method.trim(),
      },
    });
    const summary = await orderPaymentSummary(txDb, order, await loadOrderSettings(txDb));
    return { refundId: refund!.id, summary };
  });
}

export async function dismissPaymentReportAdmin(
  db: Database,
  orderId: string,
  reportId: string,
  actor: { userId: string; requestId: string },
) {
  const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!order) throw new HttpError(404, "Order not found.");
  const [updated] = await db
    .update(orderPaymentReports)
    .set({ status: "dismissed", dismissedAt: new Date(), dismissedBy: actor.userId })
    .where(
      and(
        eq(orderPaymentReports.id, reportId),
        eq(orderPaymentReports.orderId, orderId),
        eq(orderPaymentReports.status, "pending"),
      ),
    )
    .returning();
  if (!updated) throw new HttpError(404, "Pending payment report not found.");
  await writeAudit(db, {
    actorUserId: actor.userId,
    action: "order.payment_report.dismiss",
    entityType: "order",
    entityId: orderId,
    requestId: actor.requestId,
    metadata: { code: order.code, reportId },
  });
  return { dismissed: true as const };
}

/* -------------------------------------------------------------------------- */
/* Transactional order emails (never block ordering or status changes)        */
/* -------------------------------------------------------------------------- */

function moneyText(minor: number, currency: string): string {
  return `${(minor / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
}

async function sendOrderConfirmationEmail(db: Database, order: Order): Promise<void> {
  if (!order.contactEmail) return;
  const settings = await loadOrderSettings(db);
  if (!settings.statusEmailsEnabled) return;
  const banks = await listActiveBankAccounts(db);
  const link = `${publicWebUrl()}/orders/${encodeURIComponent(order.code)}/confirmation`;
  const bankText = banks
    .map(
      (bank) =>
        `${bank.bankName}: ${bank.accountName}, ${bank.accountNumber}${bank.branch ? ` (${bank.branch})` : ""}`,
    )
    .join("\n");
  const text = [
    `Thank you for ordering from Luma. Your order number is ${order.code}.`,
    `Amount due now: ${moneyText(order.depositMinor, order.currency)}`,
    `Remaining balance: ${moneyText(order.balanceMinor, order.currency)}`,
    `Order total: ${moneyText(order.totalMinor, order.currency)}`,
    "",
    "How to pay:",
    "1. Transfer the amount due using one of the accounts below.",
    `2. Put your order number ${order.code} in the transfer remark/reference.`,
    "3. Submit the payment reference on your confirmation page or track your order.",
    "",
    bankText || "Bank details are shown on your confirmation page.",
    "",
    `Confirmation: ${link}`,
  ].join("\n");
  await getEmailProvider().send({
    to: order.contactEmail,
    subject: `Order ${order.code} received`,
    text,
    html: `<pre style="font-family:inherit;white-space:pre-wrap">${escapeHtml(text)}</pre>`,
  });
}

const STATUS_EMAIL_COPY: Record<OrderStatus, { subject: string; body: string }> = {
  awaiting_payment: {
    subject: "Order awaiting payment",
    body: "Your order is awaiting payment. Use the instructions on your confirmation page.",
  },
  payment_received: {
    subject: "Payment received",
    body: "We have received your payment and will start preparing your book.",
  },
  in_progress: {
    subject: "Your book is in progress",
    body: "Your book is now in progress at the studio.",
  },
  ready: {
    subject: "Your book is ready",
    body: "Your book is ready. We will contact you to arrange collection or delivery.",
  },
  completed: {
    subject: "Order completed",
    body: "Your order is complete. Thank you for choosing Luma.",
  },
  cancelled: {
    subject: "Order cancelled",
    body: "Your order has been cancelled. Your project can be edited again if you placed it online.",
  },
};

async function sendOrderStatusEmail(
  db: Database,
  order: Order,
  status: OrderStatus,
  customerMessage?: string | null,
): Promise<void> {
  if (!order.contactEmail) return;
  const settings = await loadOrderSettings(db);
  if (!settings.statusEmailsEnabled) return;
  const copy = STATUS_EMAIL_COPY[status];
  const link = `${publicWebUrl()}/track`;
  const extra = customerMessage?.trim() ? `\n\n${customerMessage.trim()}` : "";
  const text = `Order ${order.code}\n\n${copy.body}${extra}\n\nTrack your order: ${link}`;
  await getEmailProvider().send({
    to: order.contactEmail,
    subject: `${copy.subject} — ${order.code}`,
    text,
    html: `<pre style="font-family:inherit;white-space:pre-wrap">${escapeHtml(text)}</pre>`,
  });
}

async function sendOwnerOrderNotification(
  db: Database,
  kind: "new_order" | "payment_report",
  order: Order,
): Promise<void> {
  const [row] = await db
    .select({ value: siteSettings.value })
    .from(siteSettings)
    .where(eq(siteSettings.key, "orderAlerts"))
    .limit(1);
  const value =
    row?.value && typeof row.value === "object" ? (row.value as Record<string, unknown>) : {};
  const enabled =
    kind === "new_order"
      ? value.notifyOwnerOnNewOrder === true
      : value.notifyOwnerOnCustomerReport === true;
  const ownerEmail = typeof value.ownerEmail === "string" ? value.ownerEmail.trim() : "";
  if (!enabled || !ownerEmail) return;
  const link = `${publicWebUrl()}/admin/orders/${order.id}`;
  const subject =
    kind === "new_order" ? `New order ${order.code}` : `Customer reports payment for ${order.code}`;
  const text =
    kind === "new_order"
      ? `A new order ${order.code} was placed for ${moneyText(order.totalMinor, order.currency)}.\nOpen it: ${link}`
      : `The customer reports paying for order ${order.code}. Review the report: ${link}`;
  await getEmailProvider().send({
    to: ownerEmail,
    subject,
    text,
    html: `<pre style="font-family:inherit;white-space:pre-wrap">${escapeHtml(text)}</pre>`,
  });
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
