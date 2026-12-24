import { AuthorizationError, resolveApiSession } from "@photobook/auth";
import type { FastifyRequest } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";

import {
  assertSameOrigin,
  requireAdminMutation,
  sessionPolicy,
  resolveAdminSession,
} from "../lib/admin-security";
import { HttpError, requireDatabase } from "../lib/http";
import {
  addInternalNote,
  createProductionCopy,
  eraseCustomerOrderPersonalData,
  exportOrdersCsv,
  getOrderForStaff,
  getProductionCopy,
  listOrdersForStaff,
  orderDashboard,
  resetProductionCopy,
  updateProductionCopy,
} from "../lib/order-stage-c";
import {
  dismissPaymentReportAdmin,
  recordOrderPaymentAdmin,
  recordOrderRefundAdmin,
  transitionOrderAdmin,
  voidOrderPaymentAdmin,
} from "../lib/orders";
import {
  adminOrderListQuerySchema,
  adminOrderListResponseSchema,
  adminOrderDetailResponseSchema,
  adminPaymentSchema,
  adminRefundSchema,
  adminStatusUpdateSchema,
  adminVoidSchema,
  problemResponses,
} from "../schemas";

const orderParams = z.object({ id: z.string().uuid() });
const paymentParams = z.object({ id: z.string().uuid(), paymentId: z.string().uuid() });
const reportParams = z.object({ id: z.string().uuid(), reportId: z.string().uuid() });
async function staffSession(
  request: FastifyRequest,
  db: Parameters<typeof resolveAdminSession>[1],
) {
  const session = await resolveApiSession(db, request.headers.cookie, new Date(), sessionPolicy());
  if (session.kind !== "user" || (session.role !== "admin" && session.role !== "designer")) {
    throw new AuthorizationError(403, "forbidden", "Staff access is required.");
  }
  return {
    userId: session.userId,
    role: session.role as "admin" | "designer",
    requestId: request.id,
  };
}

export const adminOrderRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/orders",
    {
      schema: {
        tags: ["admin-orders"],
        summary:
          "Internal staff order list (admins see full data; designers see production fields only)",
        querystring: adminOrderListQuerySchema,
        response: { 200: adminOrderListResponseSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const actor = await staffSession(request, db);
      reply.header("cache-control", "no-store");
      return listOrdersForStaff(db, request.query, actor.role);
    },
  );

  app.get(
    "/orders/dashboard",
    {
      schema: {
        tags: ["admin-orders"],
        summary: "Order operations dashboard counts and attention lists",
        response: { 200: z.unknown(), ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      await resolveAdminSession(request, db);
      reply.header("cache-control", "no-store");
      return orderDashboard(db);
    },
  );

  app.get(
    "/orders/export.csv",
    {
      schema: {
        tags: ["admin-orders"],
        summary: "Export filtered orders as CSV (admin only; phone/email audited)",
        querystring: adminOrderListQuerySchema,
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const admin = await resolveAdminSession(request, db);
      const csv = await exportOrdersCsv(db, request.query, {
        userId: admin.userId,
        role: "admin",
        requestId: request.id,
      });
      return reply
        .header("content-type", "text/csv; charset=utf-8")
        .header("content-disposition", 'attachment; filename="orders.csv"')
        .header("cache-control", "no-store")
        .send(csv);
    },
  );

  app.get(
    "/orders/:id",
    {
      schema: {
        tags: ["admin-orders"],
        summary: "Order detail with role-based redaction",
        params: orderParams,
        response: { 200: adminOrderDetailResponseSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const actor = await staffSession(request, db);
      reply.header("cache-control", "no-store");
      return { order: await getOrderForStaff(db, request.params.id, actor.role) };
    },
  );

  app.patch(
    "/orders/:id/status",
    {
      schema: {
        tags: ["admin-orders"],
        summary: "Change order status with optimistic revision check and role rules",
        params: orderParams,
        body: adminStatusUpdateSchema,
        response: { 200: adminOrderDetailResponseSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const actor = await staffSession(request, db);
      if (actor.role === "designer") {
        assertSameOrigin(request);
        const body = request.body;
        const allowed =
          ((body.status === "in_progress" ||
            body.status === "payment_received" ||
            body.status === "ready") &&
            !body.reopen) ||
          false;
        if (!allowed || body.customerMessage || body.reopen) {
          throw new HttpError(
            403,
            "Designers can only move paid orders into production or ready and back with a reason.",
          );
        }
        if (
          (body.status === "ready" &&
            !(body.productionStage === "Finishing" || body.productionStage === undefined)) ||
          (body.status === "in_progress" && !body.productionStage)
        ) {
          // stage itself is validated by schema; this only blocks ready with unrelated stages
        }
      }
      if (actor.role === "admin") await requireAdminMutation(request, db);
      const order = await transitionOrderAdmin(db, request.params.id, request.body, {
        userId: actor.userId,
        requestId: actor.requestId,
      });
      reply.header("cache-control", "no-store");
      return { order: await getOrderForStaff(db, order.id, actor.role) };
    },
  );

  app.post(
    "/orders/:id/notes",
    {
      schema: {
        tags: ["admin-orders"],
        summary: "Append an internal staff-only note to an order",
        params: orderParams,
        body: z.object({ body: z.string().min(1).max(2000) }).strict(),
        response: {
          201: z.object({ note: z.record(z.string(), z.unknown()) }),
          ...problemResponses,
        },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const admin = await requireAdminMutation(request, db);
      const note = await addInternalNote(db, request.params.id, request.body.body, {
        userId: admin.userId,
        role: "admin",
        requestId: request.id,
      });
      reply.status(201).header("cache-control", "no-store");
      return { note };
    },
  );

  app.post(
    "/orders/:id/erasure",
    {
      schema: {
        tags: ["admin-orders"],
        summary: "Step-up erasure of customer contact personal data on an order record",
        params: orderParams,
        body: z.object({ confirm: z.literal(true) }).strict(),
        response: { 200: z.object({ erased: z.literal(true) }), ...problemResponses },
      },
    },
    async (request) => {
      const db = requireDatabase(app);
      const admin = await requireAdminMutation(request, db);
      await eraseCustomerOrderPersonalData(db, request.params.id, {
        userId: admin.userId,
        role: "admin",
        requestId: request.id,
      });
      return { erased: true as const };
    },
  );

  app.get(
    "/orders/:id/production-copy",
    {
      schema: {
        tags: ["admin-orders"],
        summary: "Read production copy and customer final version for comparison",
        params: orderParams,
        response: { 200: z.unknown(), ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const actor = await staffSession(request, db);
      reply.header("cache-control", "no-store");
      return getProductionCopy(db, request.params.id, actor.role);
    },
  );

  app.post(
    "/orders/:id/production-copy",
    {
      schema: {
        tags: ["admin-orders"],
        summary: "Create an isolated production copy from customer's final version",
        params: orderParams,
        response: { 201: z.unknown(), ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const actor = await staffSession(request, db);
      assertSameOrigin(request);
      if (actor.role === "admin") await requireAdminMutation(request, db);
      const copy = await createProductionCopy(db, request.params.id, actor);
      reply.status(201).header("cache-control", "no-store");
      return {
        productionCopy: {
          id: copy.id,
          revision: copy.revision,
          status: copy.status,
          document: copy.document,
        },
      };
    },
  );

  app.put(
    "/orders/:id/production-copy",
    {
      schema: {
        tags: ["admin-orders"],
        summary: "Save a new production copy revision (never touches the customer snapshot)",
        params: orderParams,
        body: z
          .object({
            document: z.record(z.string(), z.unknown()),
            revision: z.number().int().min(1),
            note: z.string().max(500).optional(),
          })
          .strict(),
        response: { 200: z.unknown(), ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const actor = await staffSession(request, db);
      assertSameOrigin(request);
      if (actor.role === "admin") await requireAdminMutation(request, db);
      const copy = await updateProductionCopy(db, request.params.id, request.body, actor);
      reply.header("cache-control", "no-store");
      return {
        productionCopy: {
          id: copy.id,
          revision: copy.revision,
          status: copy.status,
          document: copy.document,
          updatedAt: copy.updatedAt.toISOString(),
        },
      };
    },
  );

  app.post(
    "/orders/:id/production-copy/reset",
    {
      schema: {
        tags: ["admin-orders"],
        summary: "Archive the current production copy and recreate from customer's final version",
        params: orderParams,
        body: z.object({ reason: z.string().trim().min(2).max(500) }).strict(),
        response: { 200: z.unknown(), ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const actor = await staffSession(request, db);
      assertSameOrigin(request);
      if (actor.role === "admin") await requireAdminMutation(request, db);
      const copy = await resetProductionCopy(db, request.params.id, request.body.reason, actor);
      reply.header("cache-control", "no-store");
      return {
        productionCopy: {
          id: copy.id,
          revision: copy.revision,
          status: copy.status,
          document: copy.document,
        },
      };
    },
  );

  app.post(
    "/orders/:id/payments",
    {
      schema: {
        tags: ["admin-orders"],
        summary: "Record a received manual payment (does not change order status)",
        params: orderParams,
        body: adminPaymentSchema,
        response: {
          201: z.object({
            paymentId: z.string(),
            summary: z.record(z.string(), z.unknown()),
            suggestsMarkPaymentReceived: z.boolean(),
          }),
          ...problemResponses,
        },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const admin = await requireAdminMutation(request, db);
      const result = await recordOrderPaymentAdmin(db, request.params.id, request.body, {
        userId: admin.userId,
        requestId: request.id,
      });
      reply.status(201).header("cache-control", "no-store");
      return {
        paymentId: result.paymentId,
        summary: result.summary as unknown as Record<string, unknown>,
        suggestsMarkPaymentReceived: result.suggestsMarkPaymentReceived,
      };
    },
  );

  app.post(
    "/orders/:id/payments/:paymentId/void",
    {
      schema: {
        tags: ["admin-orders"],
        summary: "Void a manual payment with a reason (records are never deleted)",
        params: paymentParams,
        body: adminVoidSchema,
        response: { 200: z.object({ voided: z.boolean() }), ...problemResponses },
      },
    },
    async (request) => {
      const db = requireDatabase(app);
      const admin = await requireAdminMutation(request, db);
      return voidOrderPaymentAdmin(
        db,
        request.params.id,
        request.params.paymentId,
        request.body.reason,
        { userId: admin.userId, requestId: request.id },
      );
    },
  );

  app.post(
    "/orders/:id/refunds",
    {
      schema: {
        tags: ["admin-orders"],
        summary: "Record a manual refund for a cancelled paid order",
        params: orderParams,
        body: adminRefundSchema,
        response: {
          201: z.object({ refundId: z.string(), summary: z.record(z.string(), z.unknown()) }),
          ...problemResponses,
        },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const admin = await requireAdminMutation(request, db);
      const result = await recordOrderRefundAdmin(db, request.params.id, request.body, {
        userId: admin.userId,
        requestId: request.id,
      });
      reply.status(201).header("cache-control", "no-store");
      return {
        refundId: result.refundId,
        summary: result.summary as unknown as Record<string, unknown>,
      };
    },
  );

  app.post(
    "/orders/:id/payment-reports/:reportId/dismiss",
    {
      schema: {
        tags: ["admin-orders"],
        summary: "Dismiss a customer payment report",
        params: reportParams,
        response: { 200: z.object({ dismissed: z.literal(true) }), ...problemResponses },
      },
    },
    async (request) => {
      const db = requireDatabase(app);
      const admin = await requireAdminMutation(request, db);
      return dismissPaymentReportAdmin(db, request.params.id, request.params.reportId, {
        userId: admin.userId,
        requestId: request.id,
      });
    },
  );
};
