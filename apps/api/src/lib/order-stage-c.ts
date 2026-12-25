import type { Database } from "@photobook/db";
import {
  auditLog,
  orderInternalNotes,
  orderPayments,
  orderProductionCopies,
  orderProductionCopyRevisions,
  orderRenderOutputs,
  orderSnapshots,
  orders,
  photoDerivatives,
  photos,
  siteSettings,
  users,
} from "@photobook/db/schema";
import { and, desc, eq, inArray, sql } from "drizzle-orm";

import { writeAudit } from "./admin-security";
import { validateIncomingDocument } from "./document-validation";
import { HttpError } from "./http";
import { getOrderAdminDetail, listOrdersAdmin } from "./orders";
import { requireStorage } from "./storage";
import type { OrderStatus } from "@photobook/orders";

export type StaffRole = "admin" | "designer";
export interface StaffActor {
  userId: string;
  role: StaffRole;
  requestId: string;
}

async function setting<T>(db: Database, key: string, fallback: T): Promise<T> {
  const [row] = await db.select().from(siteSettings).where(eq(siteSettings.key, key)).limit(1);
  if (!row?.value || typeof row.value !== "object") return fallback;
  return { ...fallback, ...(row.value as object) } as T;
}

interface AlertSettings {
  unpaidAttentionDays: number;
  readyNotCollectedDays: number;
  notifyOwnerOnNewOrder: boolean;
  notifyOwnerOnCustomerReport: boolean;
}

function normalize(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function phoneDigits(value: string): string {
  const digits = value.replace(/\D/g, "");
  return digits.length > 9 ? digits.slice(-9) : digits;
}

async function paidRows(db: Database, orderIds: string[]) {
  if (!orderIds.length) return [];
  return db.select().from(orderPayments).where(inArray(orderPayments.orderId, orderIds));
}

export async function listOrdersForStaff(
  db: Database,
  query: {
    status?: OrderStatus | undefined;
    paymentState?: string | undefined;
    q?: string | undefined;
    from?: string | undefined;
    to?: string | undefined;
    binding?: string | undefined;
    size?: string | undefined;
    reportedPayment?: string | undefined;
    sort: string;
    cursor?: string | undefined;
    limit: number;
  },
  role: StaffRole,
) {
  if (role === "designer") {
    const rows = await listOrdersAdmin(db, { status: query.status, limit: query.limit });
    const snapshots = rows.length
      ? await db
          .select({ orderId: orderSnapshots.orderId, productConfig: orderSnapshots.productConfig })
          .from(orderSnapshots)
          .where(
            inArray(
              orderSnapshots.orderId,
              rows.map((row) => row.id),
            ),
          )
      : [];
    const configs = new Map(
      snapshots.map((snapshot) => [
        snapshot.orderId,
        (snapshot.productConfig ?? {}) as Record<string, unknown>,
      ]),
    );
    return {
      items: rows.map((row) => {
        const config = configs.get(row.id) ?? {};
        return {
          id: row.id,
          code: row.code,
          projectId: row.projectId,
          projectTitle: row.projectTitle,
          size: typeof config.size === "string" ? config.size : null,
          binding: typeof config.binding === "string" ? config.binding : null,
          cover: typeof config.cover === "string" ? config.cover : null,
          status: row.status,
          productionStage: row.productionStage,
        };
      }),
      nextCursor: null,
      total: rows.length,
    };
  }
  const rows = await db
    .select()
    .from(orders)
    .orderBy(desc(orders.createdAt), desc(orders.id))
    .limit(2000);
  const ids = rows.map((r) => r.id);
  const payments = await paidRows(db, ids);
  const snapshots = ids.length
    ? await db
        .select({
          orderId: orderSnapshots.orderId,
          productConfig: orderSnapshots.productConfig,
          quoteLines: orderSnapshots.quoteLines,
        })
        .from(orderSnapshots)
        .where(inArray(orderSnapshots.orderId, ids))
    : [];
  const reports = ids.length
    ? await db
        .select({ orderId: sql<string>`order_id`, count: sql<number>`count(*)::int` })
        .from(sql`order_payment_reports`)
        .where(
          sql`status = 'pending' AND order_id IN (${sql.join(
            ids.map((id) => sql`${id}`),
            sql`, `,
          )})`,
        )
        .groupBy(sql`order_id`)
    : [];
  const pendingReportIds = new Set(reports.map((r) => r.orderId));
  const snapMap = new Map(snapshots.map((s) => [s.orderId, s]));
  const payMap = new Map<
    string,
    Array<{ kind: string; amountMinor: number; voidedAt: Date | null }>
  >();
  for (const p of payments) {
    const list = payMap.get(p.orderId) ?? [];
    list.push({ kind: p.kind, amountMinor: p.amountMinor, voidedAt: p.voidedAt });
    payMap.set(p.orderId, list);
  }
  let items = rows.map((order) => {
    const snap = snapMap.get(order.id);
    const config = (snap?.productConfig ?? {}) as Record<string, unknown>;
    const pays = payMap.get(order.id) ?? [];
    let net = 0;
    for (const p of pays)
      if (!p.voidedAt) net += p.kind === "payment" ? p.amountMinor : -p.amountMinor;
    net = Math.max(0, net);
    const paymentState = net <= 0 ? "unpaid" : net < order.totalMinor ? "partially_paid" : "paid";
    return {
      from: order.createdAt,
      order,
      config,
      pays,
      item: {
        id: order.id,
        code: order.code,
        projectId: order.projectId,
        projectTitle: order.projectTitle,
        thumbnailUrl: null,
        status: order.status,
        productionStage: order.productionStage,
        createdAt: order.createdAt.toISOString(),
        updatedAt: order.updatedAt.toISOString(),
        currency: order.currency,
        totalMinor: order.totalMinor,
        subtotalMinor: order.subtotalMinor,
        copies: order.copies,
        paymentState,
        netPaidMinor: net,
        paymentSummary: {
          totalMinor: order.totalMinor,
          depositMinor: order.depositMinor,
          balanceMinor: order.balanceMinor,
          paidMinor: net,
          refundedMinor: 0,
          netPaidMinor: net,
          amountDueNowMinor: Math.max(0, order.totalMinor - net),
          paymentState,
          canStartProduction: net >= order.depositMinor,
        },
        revision: order.revision,
        customerName: order.contactName,
        customerPhone: order.contactPhone,
        customerEmail: order.contactEmail,
        size:
          typeof config.size === "string"
            ? config.size
            : String((order.selections as Record<string, unknown>).size ?? ""),
        binding:
          typeof config.binding === "string"
            ? config.binding
            : String((order.selections as Record<string, unknown>).binding ?? ""),
        cover:
          typeof config.cover === "string"
            ? config.cover
            : String((order.selections as Record<string, unknown>).cover ?? ""),
        reportedPayment: pendingReportIds.has(order.id),
        reportIds: [],
        unpaidDays: Math.floor((Date.now() - order.createdAt.getTime()) / 86_400_000),
      },
    };
  });
  const needle = query.q ? normalize(query.q) : "";
  const digits = query.q ? phoneDigits(query.q) : "";
  items = items.filter(({ order, item }) => {
    if (query.status && order.status !== query.status) return false;
    if (query.paymentState && item.paymentState !== query.paymentState) return false;
    if (query.binding && item.binding.toLowerCase() !== query.binding.toLowerCase()) return false;
    if (query.size && item.size.toLowerCase() !== query.size.toLowerCase()) return false;
    if (query.reportedPayment === "true" && !item.reportedPayment) return false;
    if (query.reportedPayment === "false" && item.reportedPayment) return false;
    if (query.from && order.createdAt < new Date(query.from)) return false;
    if (query.to && order.createdAt > new Date(`${query.to}T23:59:59.999Z`)) return false;
    if (needle) {
      const tokenMatch =
        normalize(order.code).includes(needle) ||
        normalize(order.contactName).includes(needle) ||
        normalize(order.projectTitle).includes(needle);
      const phoneMatch = digits.length >= 3 && phoneDigits(order.contactPhone).includes(digits);
      if (!tokenMatch && !phoneMatch) return false;
    }
    return true;
  });
  items.sort((a, b) => {
    switch (query.sort) {
      case "oldest":
        return a.order.createdAt.getTime() - b.order.createdAt.getTime();
      case "total_desc":
        return b.order.totalMinor - a.order.totalMinor;
      case "total_asc":
        return a.order.totalMinor - b.order.totalMinor;
      case "updated":
        return b.order.updatedAt.getTime() - a.order.updatedAt.getTime();
      default:
        return b.order.createdAt.getTime() - a.order.createdAt.getTime();
    }
  });
  const counts: Record<string, number> = {};
  for (const row of items) counts[row.order.status] = (counts[row.order.status] ?? 0) + 1;
  const total = items.length;
  let offset = 0;
  if (query.cursor) {
    try {
      const decoded = JSON.parse(Buffer.from(query.cursor, "base64url").toString("utf8")) as {
        offset: number;
      };
      offset = Math.max(0, Number(decoded.offset) || 0);
    } catch {
      throw new HttpError(400, "Invalid order cursor.");
    }
  }
  const page = items.slice(offset, offset + query.limit).map(({ order, item, pays }) => ({
    ...item,
    paymentSummary: {
      totalMinor: order.totalMinor,
      depositMinor: order.depositMinor,
      balanceMinor: order.balanceMinor,
      paidMinor: pays
        .filter((p) => !p.voidedAt && p.kind === "payment")
        .reduce((s, p) => s + p.amountMinor, 0),
      refundedMinor: pays
        .filter((p) => !p.voidedAt && p.kind === "refund")
        .reduce((s, p) => s + p.amountMinor, 0),
      netPaidMinor: item.netPaidMinor,
      amountDueNowMinor: item.paymentSummary.amountDueNowMinor,
      paymentState: item.paymentState,
      canStartProduction: item.paymentSummary.canStartProduction,
    },
  }));
  const nextOffset = offset + query.limit;
  return {
    items: page,
    nextCursor:
      nextOffset < total
        ? Buffer.from(JSON.stringify({ offset: nextOffset })).toString("base64url")
        : null,
    total,
    counts,
  };
}

export async function getOrderForStaff(db: Database, orderId: string, role: StaffRole) {
  const detail = await getOrderAdminDetail(db, orderId);
  if (role === "designer") {
    const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
    if (!order) throw new HttpError(404, "Order not found.");
    const [snap] = await db
      .select()
      .from(orderSnapshots)
      .where(eq(orderSnapshots.orderId, orderId))
      .limit(1);
    const config = (snap?.productConfig ?? {}) as Record<string, unknown>;
    return {
      id: detail.id,
      code: detail.code,
      projectId: detail.projectId,
      projectTitle: detail.projectTitle,
      size: typeof config.size === "string" ? config.size : null,
      binding: typeof config.binding === "string" ? config.binding : null,
      cover: typeof config.cover === "string" ? config.cover : null,
      status: detail.status,
      productionStage: detail.productionStage,
      revision: detail.revision,
      selections: {
        paperKey: detail.selections.paperKey,
        bindingVariantKey: detail.selections.bindingVariantKey,
        coverVariantKey: detail.selections.coverVariantKey,
        premiumBoard: detail.selections.premiumBoard,
        copies: detail.selections.copies,
      },
      productionCopy: await productionCopySummary(db, order.id),
      statusMeta: {
        allowedTransitions: ["payment_received", "in_progress", "ready"].filter((s) =>
          (detail.statusMeta.allowedTransitions as string[]).includes(s),
        ),
        canMoveToInProgress: detail.statusMeta.canMoveToInProgress,
      },
    };
  }
  const [snapshot] = await db
    .select()
    .from(orderSnapshots)
    .where(eq(orderSnapshots.orderId, orderId))
    .limit(1);
  const notes = await db
    .select()
    .from(orderInternalNotes)
    .where(eq(orderInternalNotes.orderId, orderId))
    .orderBy(desc(orderInternalNotes.createdAt));
  const [copy] = await db
    .select()
    .from(orderProductionCopies)
    .where(
      and(eq(orderProductionCopies.orderId, orderId), eq(orderProductionCopies.status, "active")),
    )
    .limit(1);
  const renders = await db
    .select()
    .from(orderRenderOutputs)
    .where(eq(orderRenderOutputs.orderId, orderId));
  const config = (snapshot?.productConfig ?? {}) as Record<string, unknown>;
  const erasure = await db
    .select()
    .from(auditLog)
    .where(
      and(
        eq(auditLog.entityType, "order"),
        eq(auditLog.entityId, orderId),
        eq(auditLog.action, "order.customer_data.erase"),
      ),
    )
    .orderBy(desc(auditLog.createdAt))
    .limit(1);
  return {
    ...detail,
    item: {
      size:
        typeof config.size === "string"
          ? config.size
          : String((detail.selections as Record<string, unknown>).size ?? ""),
      binding:
        typeof config.binding === "string"
          ? config.binding
          : String((detail.selections as Record<string, unknown>).binding ?? ""),
      cover:
        typeof config.cover === "string"
          ? config.cover
          : String((detail.selections as Record<string, unknown>).cover ?? ""),
      paper: (detail.selections as Record<string, unknown>).paperKey ?? "",
      pageCount:
        (detail.preview?.document as Record<string, unknown> | undefined)?.pageCount ?? null,
      deliveryPreference: detail.contact.deliveryPreference,
    },
    internalNotes: notes.map((n) => ({
      id: n.id,
      body: n.body,
      authorUserId: n.authorUserId,
      createdAt: n.createdAt.toISOString(),
    })),
    productionCopy: copy
      ? {
          id: copy.id,
          revision: copy.revision,
          status: copy.status,
          updatedAt: copy.updatedAt.toISOString(),
        }
      : null,
    renderOutputs: renders.map((r) => ({ id: r.id, format: r.format, status: r.status })),
    erasure: { erased: erasure.length > 0, erasedAt: erasure[0]?.createdAt.toISOString() ?? null },
    previewSignedPhotos: snapshot ? await signedSnapshotPhotos(db, snapshot.photoIds) : [],
  };
}

async function productionCopySummary(db: Database, orderId: string) {
  const [copy] = await db
    .select()
    .from(orderProductionCopies)
    .where(
      and(eq(orderProductionCopies.orderId, orderId), eq(orderProductionCopies.status, "active")),
    )
    .limit(1);
  return copy
    ? {
        id: copy.id,
        revision: copy.revision,
        status: copy.status,
        updatedAt: copy.updatedAt.toISOString(),
      }
    : null;
}

async function signedSnapshotPhotos(db: Database, photoIds: string[]) {
  if (!photoIds.length) return [];
  const rows = await db.select().from(photos).where(inArray(photos.id, photoIds));
  const derivatives = await db
    .select()
    .from(photoDerivatives)
    .where(inArray(photoDerivatives.photoId, photoIds));
  const storage = (() => {
    try {
      return requireStorage();
    } catch {
      return null;
    }
  })();
  const metadata = (id: string) => {
    const photo = rows.find((p) => p.id === id);
    return {
      width: photo?.width ?? null,
      height: photo?.height ?? null,
      dpi: photo?.dpi ?? {},
      capturedAt: photo?.capturedAt?.toISOString() ?? null,
      blurScore: photo?.blurScore ?? null,
      warnings: photo?.warnings ?? [],
    };
  };
  if (!storage) {
    return photoIds.map((id) => ({ id, url: null, unavailable: true, ...metadata(id) }));
  }
  const result: Array<{
    id: string;
    url: string | null;
    unavailable: boolean;
    width: number | null;
    height: number | null;
    dpi: Record<string, unknown>;
    capturedAt: string | null;
    blurScore: number | null;
    warnings: Array<{ code: string; message: string }>;
  }> = [];
  for (const id of photoIds) {
    const photo = rows.find((p) => p.id === id);
    if (!photo) {
      result.push({ id, url: null, unavailable: true, ...metadata(id) });
      continue;
    }
    const deriv =
      derivatives.find((d) => d.photoId === id && d.kind === "preview") ??
      derivatives.find((d) => d.photoId === id && d.kind === "thumb");
    const bucket = deriv?.bucket ?? photo.originalBucket;
    const key = deriv?.objectKey ?? photo.originalKey;
    try {
      await storage.headObject({ bucket, key });
      const url = await storage.signedGetUrl({ bucket, key, expiresInSeconds: 900 });
      result.push({ id, url, unavailable: false, ...metadata(id) });
    } catch {
      result.push({ id, url: null, unavailable: true, ...metadata(id) });
    }
  }
  return result;
}

export async function addInternalNote(
  db: Database,
  orderId: string,
  body: string,
  actor: StaffActor,
) {
  const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!order) throw new HttpError(404, "Order not found.");
  const text = body.trim();
  if (!text) throw new HttpError(422, "A note is required.");
  const [note] = await db
    .insert(orderInternalNotes)
    .values({ orderId, authorUserId: actor.userId, body: text.slice(0, 2000) })
    .returning();
  await writeAudit(db, {
    actorUserId: actor.userId,
    action: "order.note.add",
    entityType: "order",
    entityId: orderId,
    requestId: actor.requestId,
    metadata: { code: order.code, noteId: note!.id },
  });
  return {
    id: note!.id,
    body: note!.body,
    authorUserId: note!.authorUserId,
    createdAt: note!.createdAt.toISOString(),
  };
}

export async function eraseCustomerOrderPersonalData(
  db: Database,
  orderId: string,
  actor: StaffActor,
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
    const before = {
      contactName: order.contactName,
      contactPhone: order.contactPhone,
      contactEmail: order.contactEmail,
      contactNote: order.contactNote,
    };
    await tx
      .update(orders)
      .set({
        contactName: "[erased]",
        contactPhone: "+100000000000",
        contactEmail: null,
        contactNote: "[erased]",
        updatedAt: new Date(),
      })
      .where(eq(orders.id, orderId));
    await writeAudit(txDb, {
      actorUserId: actor.userId,
      action: "order.customer_data.erase",
      entityType: "order",
      entityId: orderId,
      requestId: actor.requestId,
      metadata: {
        code: order.code,
        erasedFields: ["contactName", "contactPhone", "contactEmail", "contactNote"],
        previousValuesHashed: true,
      },
      before: {
        redacted: true,
        hadName: Boolean(before.contactName),
        hadPhone: Boolean(before.contactPhone),
        hadEmail: Boolean(before.contactEmail),
        hadNote: Boolean(before.contactNote),
      },
    });
    return { erased: true };
  });
}

async function snapshotDocument(db: Database, orderId: string) {
  const [snap] = await db
    .select()
    .from(orderSnapshots)
    .where(eq(orderSnapshots.orderId, orderId))
    .limit(1);
  if (!snap) throw new HttpError(404, "This order has no customer snapshot.");
  return snap;
}

export async function getProductionCopy(db: Database, orderId: string, role: StaffRole) {
  const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!order) throw new HttpError(404, "Order not found.");
  const snapshot = await snapshotDocument(db, orderId);
  const [copy] = await db
    .select()
    .from(orderProductionCopies)
    .where(
      and(eq(orderProductionCopies.orderId, orderId), eq(orderProductionCopies.status, "active")),
    )
    .limit(1);
  const revisions = copy
    ? await db
        .select()
        .from(orderProductionCopyRevisions)
        .where(eq(orderProductionCopyRevisions.copyId, copy.id))
        .orderBy(desc(orderProductionCopyRevisions.revision))
        .limit(20)
    : [];
  const photoIds = snapshot.photoIds;
  const photos = await signedSnapshotPhotos(db, photoIds);
  const [customer] = await db
    .select()
    .from(users)
    .where(eq(orders.id, orderId))
    .limit(0)
    .catch(() => []);
  void customer;
  return {
    orderId,
    orderCode: order.code,
    projectId: order.projectId,
    projectTitle: order.projectTitle,
    productConfig: snapshot.productConfig,
    customerRevision: snapshot.createdAt.toISOString(),
    customerDocument: snapshot.document,
    customerPhotos: photos,
    productionCopy: copy
      ? {
          id: copy.id,
          revision: copy.revision,
          status: copy.status,
          document: copy.document,
          updatedAt: copy.updatedAt.toISOString(),
          createdAt: copy.createdAt.toISOString(),
          revisions: revisions.map((r) => ({
            revision: r.revision,
            actorUserId: r.actorUserId,
            note: r.note,
            createdAt: r.createdAt.toISOString(),
          })),
        }
      : null,
    renderOutputs: (
      await db.select().from(orderRenderOutputs).where(eq(orderRenderOutputs.orderId, orderId))
    ).map((r) => ({ id: r.id, format: r.format, status: r.status })),
    pdfDisabledReason: "Generate print PDF (coming in Phase 7)",
    role,
  };
}

export async function createProductionCopy(db: Database, orderId: string, actor: StaffActor) {
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Database;
    const [order] = await tx.select().from(orders).where(eq(orders.id, orderId)).limit(1);
    if (!order) throw new HttpError(404, "Order not found.");
    const [existing] = await tx
      .select()
      .from(orderProductionCopies)
      .where(
        and(eq(orderProductionCopies.orderId, orderId), eq(orderProductionCopies.status, "active")),
      )
      .limit(1);
    if (existing)
      throw new HttpError(
        409,
        "An active production copy already exists. Reset it to replace it.",
        { code: "production_copy_exists" },
      );
    const [snap] = await tx
      .select()
      .from(orderSnapshots)
      .where(eq(orderSnapshots.orderId, orderId))
      .limit(1);
    if (!snap) throw new HttpError(422, "This order has no snapshot to copy.");
    const doc = structuredClone(snap.document) as Record<string, unknown>;
    const [copy] = await tx
      .insert(orderProductionCopies)
      .values({
        orderId,
        revision: 1,
        status: "active",
        document: doc,
        createdBy: actor.userId,
        updatedBy: actor.userId,
      })
      .returning();
    await tx.insert(orderProductionCopyRevisions).values({
      copyId: copy!.id,
      revision: 1,
      document: doc,
      actorUserId: actor.userId,
      note: "Created from customer's final version",
    });
    await tx.insert(orderRenderOutputs).values({ orderId, format: "print_pdf", status: "pending" });
    await writeAudit(txDb, {
      actorUserId: actor.userId,
      action: "order.production_copy.create",
      entityType: "order",
      entityId: orderId,
      requestId: actor.requestId,
      metadata: { code: order.code, copyId: copy!.id, revision: 1 },
    });
    return copy!;
  });
}

export async function updateProductionCopy(
  db: Database,
  orderId: string,
  input: { document: Record<string, unknown>; revision: number; note?: string | undefined },
  actor: StaffActor,
) {
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Database;
    const [copy] = await tx
      .select()
      .from(orderProductionCopies)
      .where(
        and(eq(orderProductionCopies.orderId, orderId), eq(orderProductionCopies.status, "active")),
      )
      .limit(1)
      .for("update");
    if (!copy) throw new HttpError(404, "Create a production copy first.");
    if (copy.revision !== input.revision)
      throw new HttpError(409, "The production copy changed elsewhere. Reload and try again.", {
        code: "revision_conflict",
      });
    const [order] = await tx.select().from(orders).where(eq(orders.id, orderId)).limit(1);
    if (!order) throw new HttpError(404, "Order not found.");
    const [snap] = await tx
      .select()
      .from(orderSnapshots)
      .where(eq(orderSnapshots.orderId, orderId))
      .limit(1);
    if (!snap) throw new HttpError(422, "This order has no snapshot.");
    const snapshotDoc = snap.document as Record<string, unknown>;
    const projectId =
      order.projectId ?? (typeof snapshotDoc.projectId === "string" ? snapshotDoc.projectId : null);
    if (!projectId) throw new HttpError(422, "This order snapshot has no project reference.");
    const validated = validateIncomingDocument(input.document, projectId);
    const snapshotProduct = snapshotDoc.product as
      { size?: unknown; binding?: unknown; coverType?: unknown } | undefined;
    if (
      snapshotProduct &&
      (validated.product.size !== snapshotProduct.size ||
        validated.product.binding !== snapshotProduct.binding ||
        validated.product.coverType !== snapshotProduct.coverType)
    ) {
      throw new HttpError(
        400,
        "Production copies cannot change the ordered book format (size, binding or cover type).",
      );
    }
    const next = copy.revision + 1;
    const doc = {
      ...(validated as unknown as Record<string, unknown>),
      revision: next,
      updatedAt: new Date().toISOString(),
    };
    const [updated] = await tx
      .update(orderProductionCopies)
      .set({ revision: next, document: doc, updatedBy: actor.userId, updatedAt: new Date() })
      .where(eq(orderProductionCopies.id, copy.id))
      .returning();
    await tx.insert(orderProductionCopyRevisions).values({
      copyId: copy.id,
      revision: next,
      document: doc,
      actorUserId: actor.userId,
      note: (input.note ?? "").slice(0, 500),
    });
    await writeAudit(txDb, {
      actorUserId: actor.userId,
      action: "order.production_copy.update",
      entityType: "order",
      entityId: orderId,
      requestId: actor.requestId,
      metadata: { copyId: copy.id, revision: next, role: actor.role },
    });
    return updated!;
  });
}

export async function resetProductionCopy(
  db: Database,
  orderId: string,
  reason: string,
  actor: StaffActor,
) {
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Database;
    const [order] = await tx.select().from(orders).where(eq(orders.id, orderId)).limit(1);
    if (!order) throw new HttpError(404, "Order not found.");
    const [copy] = await tx
      .select()
      .from(orderProductionCopies)
      .where(
        and(eq(orderProductionCopies.orderId, orderId), eq(orderProductionCopies.status, "active")),
      )
      .limit(1)
      .for("update");
    if (!copy) throw new HttpError(404, "No active production copy to reset.");
    const [snap] = await tx
      .select()
      .from(orderSnapshots)
      .where(eq(orderSnapshots.orderId, orderId))
      .limit(1);
    if (!snap) throw new HttpError(422, "This order has no snapshot.");
    await tx
      .update(orderProductionCopies)
      .set({ status: "archived", archivedAt: new Date(), updatedAt: new Date() })
      .where(eq(orderProductionCopies.id, copy.id));
    const doc = structuredClone(snap.document) as Record<string, unknown>;
    const [fresh] = await tx
      .insert(orderProductionCopies)
      .values({
        orderId,
        revision: 1,
        status: "active",
        document: doc,
        createdBy: actor.userId,
        updatedBy: actor.userId,
      })
      .returning();
    await tx.insert(orderProductionCopyRevisions).values({
      copyId: fresh!.id,
      revision: 1,
      document: doc,
      actorUserId: actor.userId,
      note: `Reset to customer's version: ${reason.trim()}`,
    });
    await writeAudit(txDb, {
      actorUserId: actor.userId,
      action: "order.production_copy.reset",
      entityType: "order",
      entityId: orderId,
      requestId: actor.requestId,
      metadata: {
        code: order.code,
        archivedCopyId: copy.id,
        newCopyId: fresh!.id,
        reason: reason.trim(),
      },
    });
    return fresh!;
  });
}

export async function orderDashboard(db: Database) {
  const alerts = await setting<AlertSettings>(db, "orderAlerts", {
    unpaidAttentionDays: 3,
    readyNotCollectedDays: 7,
    notifyOwnerOnNewOrder: false,
    notifyOwnerOnCustomerReport: false,
  });
  const rows = await db.select().from(orders);
  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const payments = await db.select().from(orderPayments);
  const revenueMinor = payments
    .filter((p) => p.kind === "payment" && !p.voidedAt && p.receivedAt >= monthStart)
    .reduce((sum, p) => sum + p.amountMinor, 0);
  const byStatus: Record<string, { count: number; totalMinor: number }> = {};
  for (const o of rows) {
    const bucket = (byStatus[o.status] ??= { count: 0, totalMinor: 0 });
    bucket.count += 1;
    bucket.totalMinor += o.totalMinor;
  }
  const reports = await db
    .select({ orderId: sql<string>`order_id`, id: sql<string>`id` })
    .from(sql`order_payment_reports`)
    .where(sql`status = 'pending'`);
  const reportOrders = new Set(reports.map((r) => r.orderId));
  const day = 86_400_000;
  const retention = await setting<{ photoRetentionDays: number }>(db, "orderRetentionPolicy", {
    photoRetentionDays: 30,
  });
  const retentionDays = Math.max(1, retention.photoRetentionDays);
  const completedThisMonth = rows.filter(
    (o) => o.status === "completed" && o.completedAt && o.completedAt >= monthStart,
  );
  const photosNearingPurge = rows
    .filter((o) => o.status === "completed" || o.status === "cancelled")
    .flatMap((o) => {
      const closedAt = (o.status === "completed" ? o.completedAt : o.cancelledAt) ?? o.updatedAt;
      const elapsed = Math.floor((now.getTime() - closedAt.getTime()) / day);
      const daysRemaining = retentionDays - elapsed;
      if (daysRemaining < 0 || daysRemaining > 7) return [];
      return [{ id: o.id, code: o.code, daysRemaining }];
    });
  return {
    cards: {
      awaitingPayment: byStatus.awaiting_payment ?? { count: 0, totalMinor: 0 },
      paymentReceived: byStatus.payment_received ?? { count: 0, totalMinor: 0 },
      inProgress: byStatus.in_progress ?? { count: 0, totalMinor: 0 },
      ready: byStatus.ready ?? { count: 0, totalMinor: 0 },
      completedThisMonth: {
        count: completedThisMonth.length,
        totalMinor: completedThisMonth.reduce((s, o) => s + o.totalMinor, 0),
      },
      revenueThisMonthMinor: revenueMinor,
    },
    needsAttention: {
      unpaid: rows
        .filter(
          (o) =>
            (o.status === "awaiting_payment" || o.status === "payment_received") &&
            now.getTime() - o.createdAt.getTime() >= alerts.unpaidAttentionDays * day,
        )
        .map((o) => ({
          id: o.id,
          code: o.code,
          days: Math.floor((now.getTime() - o.createdAt.getTime()) / day),
        })),
      reportedPayments: rows
        .filter((o) => reportOrders.has(o.id))
        .map((o) => ({ id: o.id, code: o.code })),
      readyNotCollected: rows
        .filter(
          (o) =>
            o.status === "ready" &&
            now.getTime() - o.updatedAt.getTime() >= alerts.readyNotCollectedDays * day,
        )
        .map((o) => ({
          id: o.id,
          code: o.code,
          days: Math.floor((now.getTime() - o.updatedAt.getTime()) / day),
        })),
      photosNearingPurge,
    },
    thresholds: alerts,
  };
}

export async function exportOrdersCsv(
  db: Database,
  query: Parameters<typeof listOrdersForStaff>[1],
  actor: StaffActor,
) {
  const all = await listOrdersForStaff(db, { ...query, limit: 100, cursor: undefined }, "admin");
  let cursor: string | null | undefined = all.nextCursor;
  const rows = [...all.items] as Array<Record<string, unknown>>;
  while (cursor) {
    const page = await listOrdersForStaff(db, { ...query, limit: 100, cursor }, "admin");
    rows.push(...page.items);
    cursor = page.nextCursor;
  }
  const header = [
    "order_number",
    "customer_name",
    "phone",
    "email",
    "project_title",
    "size",
    "binding",
    "total_minor",
    "currency",
    "payment_state",
    "status",
    "created_at",
  ];
  const esc = (v: unknown) => `"${String(v ?? "").replaceAll('"', '""')}"`;
  const lines = rows.map((r) =>
    [
      r.code,
      r.customerName,
      r.customerPhone,
      r.customerEmail,
      r.projectTitle,
      r.size,
      r.binding,
      r.totalMinor,
      r.currency,
      r.paymentState,
      r.status,
      r.createdAt,
    ]
      .map(esc)
      .join(","),
  );
  await writeAudit(db, {
    actorUserId: actor.userId,
    action: "order.export.csv",
    entityType: "order",
    requestId: actor.requestId,
    metadata: {
      rows: rows.length,
      filters: {
        status: query.status,
        paymentState: query.paymentState,
        reportedPayment: query.reportedPayment,
      },
    },
  });
  return [header.join(","), ...lines].join("\n");
}

export async function staffCanExport(db: Database, actor: StaffActor) {
  void db;
  return actor.role === "admin";
}
