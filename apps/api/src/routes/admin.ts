import { requireApiRole, resolveApiSession, type UserSession } from "@photobook/auth";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";

import { requireDatabase } from "../lib/http";
import { adminWhoamiResponseSchema, problemResponses } from "../schemas";

export const adminRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/whoami",
    {
      schema: {
        tags: ["admin"],
        summary: "Admin identity check",
        description:
          "Requires the admin role and an enabled two-factor policy. Phase 9 adds the TOTP setup/verify UI.",
        response: { 200: adminWhoamiResponseSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const session = await resolveApiSession(requireDatabase(app), request.headers.cookie);
      const admin = requireApiRole(session, "admin") as UserSession;

      reply.header("cache-control", "no-store");
      return {
        user: {
          id: admin.userId,
          email: admin.email,
          name: admin.name,
          role: admin.role,
          twoFactorEnabled: admin.twoFactorEnabled,
        },
        note: "Admin routes also require two-factor authentication once Phase 9 enables TOTP verification.",
      };
    },
  );
};
