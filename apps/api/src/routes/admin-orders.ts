import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";

import { requireAdminMutation, resolveAdminSession } from "../lib/admin-security";
import { requireDatabase } from "../lib/http";
import {
  dismissPaymentReportAdmin,
  getOrderAdminDetail,
  listOrdersAdmin,
  recordOrderPaymentAdmin,
  recordOrderRefundAdmin,
  transitionOrderAdmin,
  voidOrderPaymentAdmin,
} from "../lib/orders";
import {
  adminOrderDetailResponseSchema,
  adminOrderListQuerySchema,
  adminOrderListResponseSchema,
  adminPaymentSchema,
  adminRefundSchema,
  adminStatusUpdateSchema,
  adminVoidSchema,
  problemResponses,
} from "../schemas";

const orderParams = z.object({ id: z.string().uuid() });
const paymentParams = z.object({ id: z.string().uuid(), paymentId: z.string().uuid() });
const reportParams = z.object({ id: z.string().uuid(), reportId: z.string().uuid() });

export const adminOrderRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/orders",
    {
      schema: {
        tags: ["admin-orders"],
        summary: "Internal admin order list",
        querystring: adminOrderListQuerySchema,
        response: { 200: adminOrderListResponseSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      await resolveAdminSession(request, db);
      reply.header("cache-control", "no-store");
      return { items: await listOrdersAdmin(db, request.query) };
    },
  );

  app.get(
    "/orders/:id",
    {
      schema: {
        tags: ["admin-orders"],
        summary: "Internal admin order detail including payment and customer contact data",
        params: orderParams,
        response: { 200: adminOrderDetailResponseSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      await resolveAdminSession(request, db);
      reply.header("cache-control", "no-store");
      return { order: await getOrderAdminDetail(db, request.params.id) };
    },
  );

  app.patch(
    "/orders/:id/status",
    {
      schema: {
        tags: ["admin-orders"],
        summary: "Change order status with optimistic revision check",
        params: orderParams,
        body: adminStatusUpdateSchema,
        response: { 200: adminOrderDetailResponseSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const admin = await requireAdminMutation(request, db);
      const order = await transitionOrderAdmin(db, request.params.id, request.body, {
        userId: admin.userId,
        requestId: request.id,
      });
      reply.header("cache-control", "no-store");
      const detail = await getOrderAdminDetail(db, order.id);
      return { order: detail };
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
        {
          userId: admin.userId,
          requestId: request.id,
        },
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
          201: z.object({
            refundId: z.string(),
            summary: z.record(z.string(), z.unknown()),
          }),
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
