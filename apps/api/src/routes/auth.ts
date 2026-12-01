import {
  claimGuestSession,
  createGuestSession,
  GUEST_COOKIE_NAME,
  parseCookieHeader,
  requireApiRole,
  requireUser,
  resolveApiSession,
  resolveGuestSession,
  serializeApiSession,
} from "@photobook/auth";
import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";

import { env } from "../env";
import { requireDatabase } from "../lib/http";
import {
  claimGuestResponseSchema,
  guestResponseSchema,
  problemResponses,
  sessionResponseSchema,
} from "../schemas";

function guestCookie(token: string, maxAgeSeconds: number): string {
  const secure = env.NODE_ENV === "production" ? "; Secure" : "";
  return `${GUEST_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure}`;
}

export const authRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/session",
    {
      schema: {
        tags: ["auth"],
        summary: "Resolve the current user or guest session",
        response: { 200: sessionResponseSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const session = await resolveApiSession(requireDatabase(app), request.headers.cookie);
      reply.header("cache-control", "no-store");
      return { session: serializeApiSession(session) };
    },
  );

  app.post(
    "/guest",
    {
      config: {
        rateLimit: { max: 10, timeWindow: "1 minute" },
      },
      schema: {
        tags: ["auth"],
        summary: "Create or reuse an anonymous guest session",
        description:
          "The opaque token is returned only as an HttpOnly cookie. Repeated calls reuse a valid existing guest cookie.",
        response: { 200: guestResponseSchema, 201: guestResponseSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const existingToken = parseCookieHeader(request.headers.cookie).get(GUEST_COOKIE_NAME);

      if (existingToken) {
        const existing = await resolveGuestSession(db, existingToken);
        if (existing) {
          return reply.status(200).send({
            created: false,
            expiresAt: existing.expiresAt.toISOString(),
          });
        }
      }

      const created = await createGuestSession(db, {
        ttlDays: env.GUEST_SESSION_TTL_DAYS,
      });
      const maxAge = Math.max(
        1,
        Math.floor((created.session.expiresAt.getTime() - Date.now()) / 1000),
      );

      reply.header("set-cookie", guestCookie(created.token, maxAge));
      reply.header("cache-control", "no-store");
      return reply.status(201).send({
        created: true,
        expiresAt: created.session.expiresAt.toISOString(),
      });
    },
  );

  app.post(
    "/guest/claim",
    {
      config: {
        rateLimit: { max: 20, timeWindow: "1 minute" },
      },
      schema: {
        tags: ["auth"],
        summary: "Claim the current guest session for the signed-in user",
        description:
          "Requires a signed-in Auth.js user session. Returns claimed=false when there is no unclaimed guest cookie.",
        response: { 200: claimGuestResponseSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const session = requireUser(await resolveApiSession(db, request.headers.cookie));
      const token = parseCookieHeader(request.headers.cookie).get(GUEST_COOKIE_NAME);
      const claimed = token ? await claimGuestSession(db, token, session.userId) : undefined;

      reply.header("cache-control", "no-store");
      return { claimed: Boolean(claimed) };
    },
  );

  app.get(
    "/admin-check",
    {
      schema: {
        tags: ["auth"],
        summary: "Admin role and 2FA policy probe",
        response: {
          200: z.object({ ok: z.literal(true), role: z.literal("admin") }),
          ...problemResponses,
        },
      },
    },
    async (request, reply) => {
      const session = await resolveApiSession(requireDatabase(app), request.headers.cookie);
      requireApiRole(session, "admin");
      reply.header("cache-control", "no-store");
      return { ok: true as const, role: "admin" as const };
    },
  );
};
