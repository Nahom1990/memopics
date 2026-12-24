import { resolveApiSession } from "@photobook/auth";
import { createHash } from "node:crypto";
import { env } from "../env";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";

import { HttpError, requireDatabase } from "../lib/http";
import { readLockout, recordAuthFailure, clearAuthFailures } from "../lib/lockout";
import {
  cancelOrderByCustomer,
  createOrder,
  getOrderDetailForSession,
  listOrdersForSession,
  orderConfig,
  submitPaymentReport,
  trackOrderPublic,
} from "../lib/orders";
import {
  cancelOrderSchema,
  createOrderSchema,
  orderConfigResponseSchema,
  orderDetailResponseSchema,
  orderListResponseSchema,
  paymentReportSchema,
  problemResponses,
  trackOrderResponseSchema,
  trackOrderSchema,
} from "../schemas";

const orderCodeParams = z.object({ code: z.string().min(4).max(80) });

function codeKey(code: string): string {
  return createHash("sha256").update(code.trim().toUpperCase()).digest("hex").slice(0, 32);
}

export const orderRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/orders/config",
    {
      schema: {
        tags: ["orders"],
        summary: "Public checkout configuration and signed-in contact prefills",
        response: { 200: orderConfigResponseSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const session = await resolveApiSession(db, request.headers.cookie);
      reply.header("cache-control", "no-store");
      return orderConfig(db, session);
    },
  );

  app.get(
    "/orders",
    {
      schema: {
        tags: ["orders"],
        summary: "List the signed-in customer's orders",
        response: { 200: orderListResponseSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const session = await resolveApiSession(db, request.headers.cookie);
      if (session.kind !== "user") throw new HttpError(401, "Sign in to view your orders.");
      reply.header("cache-control", "no-store");
      return { items: await listOrdersForSession(db, session) };
    },
  );

  app.post(
    "/orders",
    {
      config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
      schema: {
        tags: ["orders"],
        summary: "Create an order from a saved, locked-in book revision",
        body: createOrderSchema,
        response: {
          200: orderDetailResponseSchema,
          201: orderDetailResponseSchema,
          ...problemResponses,
        },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const session = await resolveApiSession(db, request.headers.cookie);
      const key = request.headers["idempotency-key"];
      const idempotencyKey = Array.isArray(key) ? key[0] : key;
      const userAgent =
        typeof request.headers["user-agent"] === "string"
          ? request.headers["user-agent"].slice(0, 200)
          : "";
      const ipSalt = env.AUTH_SECRET ?? "local-consent-ip-salt";
      const ipHash = createHash("sha256")
        .update(`${ipSalt}:${request.ip}`)
        .digest("hex")
        .slice(0, 32);
      const result = await createOrder(
        db,
        session,
        request.body,
        idempotencyKey ?? "",
        request.id,
        { ipHash, userAgentSummary: userAgent },
      );
      reply
        .status(result.replayed ? 200 : 201)
        .header("cache-control", "no-store")
        .header("idempotent-replayed", String(result.replayed));
      return { order: await getOrderDetailForSession(db, result.order.code, session) };
    },
  );

  app.get(
    "/orders/:code",
    {
      schema: {
        tags: ["orders"],
        summary: "Read an order visible to the signed-in customer or guest session",
        params: orderCodeParams,
        response: { 200: orderDetailResponseSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const session = await resolveApiSession(db, request.headers.cookie);
      const order = await getOrderDetailForSession(db, request.params.code, session);
      reply.header("cache-control", "no-store");
      return { order };
    },
  );

  app.post(
    "/orders/:code/cancel",
    {
      config: { rateLimit: { max: 10, timeWindow: "1 minute" } },
      schema: {
        tags: ["orders"],
        summary: "Cancel an order while it is awaiting payment",
        params: orderCodeParams,
        body: cancelOrderSchema,
        response: { 200: orderDetailResponseSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const session = await resolveApiSession(db, request.headers.cookie);
      await cancelOrderByCustomer(db, request.params.code, session, request.body.reason);
      reply.header("cache-control", "no-store");
      return { order: await getOrderDetailForSession(db, request.params.code, session) };
    },
  );

  app.post(
    "/orders/:code/payment-report",
    {
      config: { rateLimit: { max: 5, timeWindow: "10 minutes" } },
      schema: {
        tags: ["orders"],
        summary: "Tell the studio that a bank transfer has been made (never changes status)",
        params: orderCodeParams,
        body: paymentReportSchema,
        response: {
          201: z.object({ id: z.string(), status: z.literal("pending") }),
          ...problemResponses,
        },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const session = await resolveApiSession(db, request.headers.cookie);
      const report = request.body.phone
        ? await submitPaymentReport(db, request.params.code, request.body.phone, {
            bankName: request.body.bankName,
            reference: request.body.reference,
          })
        : await submitPaymentReport(
            db,
            request.params.code,
            "",
            {
              bankName: request.body.bankName,
              reference: request.body.reference,
            },
            { session, bypassPhone: true },
          );
      reply.status(201).header("cache-control", "no-store");
      return report;
    },
  );

  app.post(
    "/orders/track",
    {
      config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
      schema: {
        tags: ["orders"],
        summary: "Track an order using its code and phone number",
        body: trackOrderSchema,
        response: { 200: trackOrderResponseSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const codeHash = codeKey(request.body.code);
      const codeLock = await readLockout(db, `track-code:${codeHash}`);
      const ipLock = await readLockout(db, `track-ip-code:${request.ip}:${codeHash}`);
      if (codeLock.locked || ipLock.locked) {
        const retry = Math.max(codeLock.retryAfterSeconds, ipLock.retryAfterSeconds, 1);
        reply.header("retry-after", String(retry));
        throw new HttpError(429, "Too many attempts. Please wait a moment and try again.");
      }
      try {
        const result = await trackOrderPublic(db, {
          code: request.body.code,
          phone: request.body.phone,
        });
        await Promise.all([
          clearAuthFailures(db, `track-ip-code:${request.ip}:${codeHash}`).catch(() => undefined),
        ]);
        reply.header("cache-control", "no-store");
        return result;
      } catch (error) {
        if (error instanceof HttpError && error.statusCode === 404) {
          await Promise.all([
            recordAuthFailure(db, `track-code:${codeHash}`, { threshold: 8, baseSeconds: 30 }),
            recordAuthFailure(db, `track-ip-code:${request.ip}:${codeHash}`, {
              threshold: 5,
              baseSeconds: 30,
            }),
          ]);
          reply.header("cache-control", "no-store");
          // Deliberately identical for unknown codes and wrong phones.
          throw new HttpError(404, "We could not find an order with those details.");
        }
        throw error;
      }
    },
  );
};
