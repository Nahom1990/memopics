import {
  AuthorizationError,
  generateOpaqueToken,
  hashOpaqueToken,
  requireUser,
  resolveApiSession,
} from "@photobook/auth";
import type { Database } from "@photobook/db";
import {
  adminInvitations,
  auditLog,
  projects,
  sessions,
  templates,
  twoFactorRecoveryCodes,
  users,
} from "@photobook/db/schema";
import { and, count, desc, eq, ilike, isNull, lt, or, sql } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";

import { env } from "../env";
import {
  assertSameOrigin,
  publicWebUrl,
  requireAdminMutation,
  resolveAdminSession,
  sessionPolicy,
  writeAudit,
} from "../lib/admin-security";
import { getEmailProvider } from "../lib/email";
import { HttpError, requireDatabase } from "../lib/http";
import { adminWhoamiResponseSchema, problemResponses, sessionResponseSchema } from "../schemas";

const adminUserSchema = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string().nullable(),
  role: z.enum(["customer", "designer", "admin"]),
  twoFactorEnabled: z.boolean(),
  disabledAt: z.string().nullable(),
  lastSignInAt: z.string().nullable(),
  createdAt: z.string(),
});

const cursorSchema = z.object({
  at: z.string(),
  id: z.string(),
});

const userQuerySchema = z.object({
  q: z.string().max(120).optional(),
  role: z.enum(["customer", "designer", "admin"]).optional(),
  status: z.enum(["active", "disabled"]).optional(),
  cursor: z.string().max(500).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

const auditQuerySchema = z.object({
  q: z.string().max(120).optional(),
  action: z.string().max(120).optional(),
  entityType: z.string().max(80).optional(),
  cursor: z.string().max(500).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

function encodeCursor(value: { at: Date; id: string }): string {
  return Buffer.from(JSON.stringify({ at: value.at.toISOString(), id: value.id }), "utf8")
    .toString("base64url")
    .toString();
}

function decodeCursor(value: string | undefined): { at: Date; id: string } | null {
  if (!value) return null;
  try {
    const parsed = cursorSchema.parse(JSON.parse(Buffer.from(value, "base64url").toString("utf8")));
    const at = new Date(parsed.at);
    if (Number.isNaN(at.getTime())) throw new Error("invalid date");
    return { at, id: parsed.id };
  } catch {
    throw new HttpError(400, "Invalid pagination cursor.");
  }
}

function iso(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

function userDto(row: {
  id: string;
  email: string;
  name: string | null;
  role: "customer" | "designer" | "admin";
  twoFactorEnabled: boolean;
  disabledAt: Date | null;
  lastSignInAt: Date | null;
  createdAt: Date;
}) {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    twoFactorEnabled: row.twoFactorEnabled,
    disabledAt: iso(row.disabledAt),
    lastSignInAt: iso(row.lastSignInAt),
    createdAt: row.createdAt.toISOString(),
  };
}

async function activeAdminCount(db: Database, excludeUserId?: string): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(users)
    .where(
      and(
        eq(users.role, "admin"),
        isNull(users.disabledAt),
        excludeUserId ? sql`${users.id} <> ${excludeUserId}` : undefined,
      ),
    );
  return Number(row?.total ?? 0);
}

function metadataString(metadata: Record<string, unknown>, key: string): string | null {
  const value = metadata[key];
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

export const adminRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/whoami",
    {
      schema: {
        tags: ["admin"],
        summary: "Admin identity check",
        response: { 200: adminWhoamiResponseSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const admin = await resolveAdminSession(request, requireDatabase(app));
      reply.header("cache-control", "no-store");
      return {
        user: {
          id: admin.userId,
          email: admin.email,
          name: admin.name,
          role: admin.role,
          twoFactorEnabled: admin.twoFactorEnabled,
          twoFactorVerified: Boolean(admin.twoFactorVerifiedAt),
        },
        note: "Admin routes require a verified TOTP session. Sensitive mutations require a fresh step-up.",
      };
    },
  );

  app.get(
    "/dashboard",
    {
      schema: {
        tags: ["admin"],
        summary: "Admin dashboard counts and recent activity",
        response: {
          200: z.object({
            templateStatus: z.record(z.string(), z.number().int()),
            recentTemplates: z.array(
              z.object({
                id: z.string(),
                slug: z.string(),
                name: z.string(),
                status: z.string(),
                coverImageUrl: z.string(),
                updatedAt: z.string(),
              }),
            ),
            recentProjects: z.array(
              z.object({
                id: z.string(),
                title: z.string(),
                ownerEmail: z.string().nullable(),
                templateName: z.string().nullable(),
                createdAt: z.string(),
              }),
            ),
            needsAttention: z.array(
              z.object({
                id: z.string(),
                name: z.string(),
                reason: z.string(),
              }),
            ),
          }),
          ...problemResponses,
        },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      await resolveAdminSession(request, db);

      const [statusRows, recentTemplates, recentProjects, allTemplates] = await Promise.all([
        db
          .select({ status: templates.status, total: count() })
          .from(templates)
          .groupBy(templates.status),
        db
          .select({
            id: templates.id,
            slug: templates.slug,
            name: templates.name,
            status: templates.status,
            coverImageUrl: templates.coverImageUrl,
            updatedAt: templates.updatedAt,
          })
          .from(templates)
          .orderBy(desc(templates.updatedAt))
          .limit(5),
        db
          .select({
            id: projects.id,
            title: projects.title,
            ownerEmail: users.email,
            templateName: templates.name,
            createdAt: projects.createdAt,
          })
          .from(projects)
          .leftJoin(users, eq(projects.userId, users.id))
          .leftJoin(templates, eq(projects.templateId, templates.id))
          .where(isNull(projects.deletedAt))
          .orderBy(desc(projects.createdAt))
          .limit(5),
        db
          .select({
            id: templates.id,
            name: templates.name,
            coverImageUrl: templates.coverImageUrl,
            metadata: templates.metadata,
          })
          .from(templates)
          .orderBy(desc(templates.updatedAt))
          .limit(200),
      ]);

      const needsAttention: Array<{ id: string; name: string; reason: string }> = [];
      for (const template of allTemplates) {
        const metadata = template.metadata ?? {};
        const gallery = metadata.gallery;
        const reason = !template.coverImageUrl.trim()
          ? "Missing cover image"
          : !Array.isArray(gallery) || gallery.length === 0
            ? "No gallery images"
            : !metadataString(metadata, "license") && !metadataString(metadata, "licence")
              ? "Licence/source not recorded"
              : null;
        if (reason) needsAttention.push({ id: template.id, name: template.name, reason });
        if (needsAttention.length >= 12) break;
      }

      reply.header("cache-control", "no-store");
      return {
        templateStatus: Object.fromEntries(
          statusRows.map((row) => [row.status, Number(row.total)]),
        ),
        recentTemplates: recentTemplates.map((row) => ({
          ...row,
          updatedAt: row.updatedAt.toISOString(),
        })),
        recentProjects: recentProjects.map((row) => ({
          ...row,
          createdAt: row.createdAt.toISOString(),
        })),
        needsAttention,
      };
    },
  );

  app.get(
    "/users",
    {
      schema: {
        tags: ["admin"],
        summary: "List users with cursor pagination",
        querystring: userQuerySchema,
        response: {
          200: z.object({
            items: z.array(adminUserSchema),
            nextCursor: z.string().nullable(),
          }),
          ...problemResponses,
        },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      await resolveAdminSession(request, db);
      const cursor = decodeCursor(request.query.cursor);
      const conditions = [];

      if (request.query.q) {
        const term = `%${request.query.q.trim()}%`;
        conditions.push(or(ilike(users.email, term), ilike(users.name, term)));
      }
      if (request.query.role) conditions.push(eq(users.role, request.query.role));
      if (request.query.status === "active") conditions.push(isNull(users.disabledAt));
      if (request.query.status === "disabled")
        conditions.push(sql`${users.disabledAt} IS NOT NULL`);
      if (cursor) {
        conditions.push(
          or(
            lt(users.createdAt, cursor.at),
            and(eq(users.createdAt, cursor.at), lt(users.id, cursor.id)),
          ),
        );
      }

      const rows = await db
        .select({
          id: users.id,
          email: users.email,
          name: users.name,
          role: users.role,
          twoFactorEnabled: users.twoFactorEnabled,
          disabledAt: users.disabledAt,
          lastSignInAt: users.lastSignInAt,
          createdAt: users.createdAt,
        })
        .from(users)
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(desc(users.createdAt), desc(users.id))
        .limit(request.query.limit + 1);

      const page = rows.slice(0, request.query.limit);
      const last = page[page.length - 1];
      reply.header("cache-control", "no-store");
      return {
        items: page.map(userDto),
        nextCursor:
          rows.length > request.query.limit && last
            ? encodeCursor({ at: last.createdAt, id: last.id })
            : null,
      };
    },
  );

  app.post(
    "/invitations",
    {
      config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
      schema: {
        tags: ["admin"],
        summary: "Invite a designer or admin by expiring email link",
        body: z.object({
          email: z.email(),
          role: z.enum(["designer", "admin"]),
        }),
        response: {
          201: z.object({
            id: z.string(),
            email: z.string(),
            role: z.enum(["designer", "admin"]),
            expiresAt: z.string(),
          }),
          ...problemResponses,
        },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const admin = await requireAdminMutation(request, db);
      const email = request.body.email.trim().toLowerCase();
      const now = new Date();
      const token = generateOpaqueToken(32);
      const expiresAt = new Date(now.getTime() + env.ADMIN_INVITATION_TTL_HOURS * 3_600_000);

      const invitation = await db.transaction(async (tx) => {
        await tx
          .update(adminInvitations)
          .set({ revokedAt: now })
          .where(
            and(
              eq(adminInvitations.email, email),
              isNull(adminInvitations.acceptedAt),
              isNull(adminInvitations.revokedAt),
            ),
          );

        const [created] = await tx
          .insert(adminInvitations)
          .values({
            email,
            role: request.body.role,
            tokenHash: hashOpaqueToken(token),
            invitedBy: admin.userId,
            expiresAt,
          })
          .returning({ id: adminInvitations.id });
        if (!created) throw new HttpError(500, "Could not create the invitation.");

        await writeAudit(tx as unknown as Database, {
          actorUserId: admin.userId,
          action: "admin.invite.create",
          entityType: "admin_invitation",
          entityId: created.id,
          requestId: request.id,
          metadata: { email, role: request.body.role, expiresAt: expiresAt.toISOString() },
        });

        return created;
      });

      const inviteUrl = `${publicWebUrl()}/admin/invite/${encodeURIComponent(token)}`;
      try {
        await getEmailProvider().send({
          to: email,
          subject: `You are invited to the Luma ${request.body.role} team`,
          text: `Open this link to accept the ${request.body.role} invitation. It expires in ${env.ADMIN_INVITATION_TTL_HOURS} hours:\n\n${inviteUrl}\n\nSign in with this email address to accept.`,
          html: `<p>You are invited to the Luma <strong>${request.body.role}</strong> team.</p><p><a href="${inviteUrl}">Accept the invitation</a></p><p>Sign in with <strong>${email}</strong>. This link expires in ${env.ADMIN_INVITATION_TTL_HOURS} hours.</p>`,
        });
      } catch (error) {
        await db.transaction(async (tx) => {
          await tx
            .update(adminInvitations)
            .set({ revokedAt: now })
            .where(eq(adminInvitations.id, invitation.id));
          await writeAudit(tx as unknown as Database, {
            actorUserId: admin.userId,
            action: "admin.invite.email_failed",
            entityType: "admin_invitation",
            entityId: invitation.id,
            requestId: request.id,
            metadata: { email, role: request.body.role },
          });
        });
        request.log.warn({ err: error }, "admin invitation email failed");
        throw new HttpError(502, "The invitation email could not be sent. Try again.");
      }

      reply.header("cache-control", "no-store");
      reply.code(201);
      return {
        id: invitation.id,
        email,
        role: request.body.role,
        expiresAt: expiresAt.toISOString(),
      };
    },
  );

  app.get(
    "/invitations",
    {
      schema: {
        tags: ["admin"],
        summary: "List recent team invitations",
        response: {
          200: z.object({
            items: z.array(
              z.object({
                id: z.string(),
                email: z.string(),
                role: z.enum(["customer", "designer", "admin"]),
                expiresAt: z.string(),
                acceptedAt: z.string().nullable(),
                revokedAt: z.string().nullable(),
                createdAt: z.string(),
              }),
            ),
          }),
          ...problemResponses,
        },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      await resolveAdminSession(request, db);
      const rows = await db
        .select()
        .from(adminInvitations)
        .orderBy(desc(adminInvitations.createdAt))
        .limit(50);
      reply.header("cache-control", "no-store");
      return {
        items: rows.map((row) => ({
          id: row.id,
          email: row.email,
          role: row.role,
          expiresAt: row.expiresAt.toISOString(),
          acceptedAt: iso(row.acceptedAt),
          revokedAt: iso(row.revokedAt),
          createdAt: row.createdAt.toISOString(),
        })),
      };
    },
  );

  app.post(
    "/invitations/accept",
    {
      config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
      schema: {
        tags: ["admin"],
        summary: "Accept a team invitation for the signed-in email",
        body: z.object({ token: z.string().min(20).max(200) }),
        response: {
          200: z.object({ role: z.enum(["designer", "admin"]) }),
          ...problemResponses,
        },
      },
    },
    async (request, reply) => {
      assertSameOrigin(request);
      const db = requireDatabase(app);
      const session = await resolveApiSession(
        db,
        request.headers.cookie,
        new Date(),
        sessionPolicy(),
      );
      const user = requireUser(session);
      const now = new Date();

      const role = await db.transaction(async (tx) => {
        const [invitation] = await tx
          .select()
          .from(adminInvitations)
          .where(eq(adminInvitations.tokenHash, hashOpaqueToken(request.body.token)))
          .limit(1)
          .for("update");

        if (
          !invitation ||
          invitation.acceptedAt ||
          invitation.revokedAt ||
          invitation.expiresAt <= now ||
          invitation.email.toLowerCase() !== user.email.toLowerCase() ||
          (invitation.role !== "designer" && invitation.role !== "admin")
        ) {
          throw new HttpError(400, "This invitation is invalid or has expired.");
        }

        await tx
          .update(users)
          .set({
            role: invitation.role,
            emailVerified: user.twoFactorEnabled ? undefined : new Date(),
            disabledAt: null,
            updatedAt: now,
          })
          .where(eq(users.id, user.userId));
        await tx
          .update(adminInvitations)
          .set({ acceptedAt: now, acceptedBy: user.userId })
          .where(eq(adminInvitations.id, invitation.id));
        await writeAudit(tx as unknown as Database, {
          actorUserId: user.userId,
          action: "admin.invite.accept",
          entityType: "user",
          entityId: user.userId,
          requestId: request.id,
          metadata: { role: invitation.role },
        });
        return invitation.role;
      });

      reply.header("cache-control", "no-store");
      return { role: role as "designer" | "admin" };
    },
  );

  app.patch(
    "/users/:id",
    {
      schema: {
        tags: ["admin"],
        summary: "Change a user role or disable/enable an account",
        params: z.object({ id: z.uuid() }),
        body: z.object({
          role: z.enum(["customer", "designer", "admin"]).optional(),
          disabled: z.boolean().optional(),
        }),
        response: { 200: adminUserSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const admin = await requireAdminMutation(request, db);
      const now = new Date();

      const updated = await db.transaction(async (tx) => {
        // Serialise last-admin changes so two concurrent demotions cannot both
        // observe another active admin and leave the system with none.
        await tx
          .select({ id: users.id })
          .from(users)
          .where(eq(users.role, "admin"))
          .orderBy(users.id)
          .for("update");

        const [target] = await tx
          .select()
          .from(users)
          .where(eq(users.id, request.params.id))
          .limit(1)
          .for("update");
        if (!target) throw new HttpError(404, "User not found.");

        const nextRole = request.body.role ?? target.role;
        const nextDisabled =
          request.body.disabled === undefined
            ? target.disabledAt
            : request.body.disabled
              ? (target.disabledAt ?? now)
              : null;

        const removesAdmin =
          target.role === "admin" && (nextRole !== "admin" || nextDisabled !== null);
        if (removesAdmin && (await activeAdminCount(tx as unknown as Database, target.id)) === 0) {
          throw new HttpError(409, "The last remaining admin cannot be demoted or disabled.");
        }

        if (request.body.role === undefined && request.body.disabled === undefined) {
          return target;
        }

        const [row] = await tx
          .update(users)
          .set({
            role: nextRole,
            disabledAt: nextDisabled,
            updatedAt: now,
          })
          .where(eq(users.id, target.id))
          .returning();

        const revoke = nextDisabled !== null || nextRole !== target.role;
        if (revoke) {
          await tx.delete(sessions).where(eq(sessions.userId, target.id));
        }

        await writeAudit(tx as unknown as Database, {
          actorUserId: admin.userId,
          action: "admin.user.update",
          entityType: "user",
          entityId: target.id,
          requestId: request.id,
          before: {
            role: target.role,
            disabled: target.disabledAt !== null,
          },
          after: { role: nextRole, disabled: nextDisabled !== null },
        });

        return row ?? target;
      });

      reply.header("cache-control", "no-store");
      return userDto(updated);
    },
  );

  app.post(
    "/users/:id/reset-2fa",
    {
      schema: {
        tags: ["admin"],
        summary: "Reset another user's TOTP enrolment (audited)",
        params: z.object({ id: z.uuid() }),
        response: {
          200: z.object({ ok: z.literal(true), sessionsRevoked: z.number().int() }),
          ...problemResponses,
        },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const admin = await requireAdminMutation(request, db);
      const [target] = await db
        .select({ id: users.id, email: users.email })
        .from(users)
        .where(eq(users.id, request.params.id))
        .limit(1);
      if (!target) throw new HttpError(404, "User not found.");

      const revoked = await db.transaction(async (tx) => {
        await tx
          .update(users)
          .set({ twoFactorEnabled: false, twoFactorSecret: null, updatedAt: new Date() })
          .where(eq(users.id, target.id));
        await tx.delete(twoFactorRecoveryCodes).where(eq(twoFactorRecoveryCodes.userId, target.id));
        const removed = await tx
          .delete(sessions)
          .where(
            target.id === admin.userId
              ? and(
                  eq(sessions.userId, target.id),
                  sql`${sessions.sessionToken} <> ${admin.sessionToken}`,
                )
              : eq(sessions.userId, target.id),
          )
          .returning({ token: sessions.sessionToken });
        await writeAudit(tx as unknown as Database, {
          actorUserId: admin.userId,
          action: "admin.user.2fa_reset",
          entityType: "user",
          entityId: target.id,
          requestId: request.id,
          metadata: { email: target.email, sessionsRevoked: removed.length },
        });
        return removed.length;
      });

      reply.header("cache-control", "no-store");
      return { ok: true as const, sessionsRevoked: revoked };
    },
  );

  app.get(
    "/audit",
    {
      schema: {
        tags: ["admin"],
        summary: "Filterable audit log",
        querystring: auditQuerySchema,
        response: {
          200: z.object({
            items: z.array(
              z.object({
                id: z.string(),
                action: z.string(),
                entityType: z.string(),
                entityId: z.string().nullable(),
                actorEmail: z.string().nullable(),
                metadata: z.record(z.string(), z.unknown()),
                createdAt: z.string(),
              }),
            ),
            nextCursor: z.string().nullable(),
          }),
          ...problemResponses,
        },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      await resolveAdminSession(request, db);
      const cursor = decodeCursor(request.query.cursor);
      const conditions = [];

      if (request.query.q) {
        const term = `%${request.query.q.trim()}%`;
        conditions.push(
          or(
            ilike(auditLog.action, term),
            ilike(auditLog.entityType, term),
            ilike(auditLog.entityId, term),
            ilike(users.email, term),
          ),
        );
      }
      if (request.query.action) conditions.push(eq(auditLog.action, request.query.action));
      if (request.query.entityType) {
        conditions.push(eq(auditLog.entityType, request.query.entityType));
      }
      if (cursor) {
        conditions.push(
          or(
            lt(auditLog.createdAt, cursor.at),
            and(eq(auditLog.createdAt, cursor.at), lt(auditLog.id, cursor.id)),
          ),
        );
      }

      const rows = await db
        .select({
          id: auditLog.id,
          action: auditLog.action,
          entityType: auditLog.entityType,
          entityId: auditLog.entityId,
          actorEmail: users.email,
          metadata: auditLog.metadata,
          createdAt: auditLog.createdAt,
        })
        .from(auditLog)
        .leftJoin(users, eq(auditLog.actorUserId, users.id))
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
        .limit(request.query.limit + 1);

      const page = rows.slice(0, request.query.limit);
      const last = page[page.length - 1];
      reply.header("cache-control", "no-store");
      return {
        items: page.map((row) => ({
          id: row.id,
          action: row.action,
          entityType: row.entityType,
          entityId: row.entityId,
          actorEmail: row.actorEmail,
          metadata: row.metadata,
          createdAt: row.createdAt.toISOString(),
        })),
        nextCursor:
          rows.length > request.query.limit && last
            ? encodeCursor({ at: last.createdAt, id: last.id })
            : null,
      };
    },
  );

  app.get(
    "/session",
    {
      schema: {
        tags: ["admin"],
        summary: "Admin session shape with 2FA state",
        response: { 200: sessionResponseSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const session = await resolveApiSession(
        db,
        request.headers.cookie,
        new Date(),
        sessionPolicy(),
      );
      if (session.kind !== "user" || session.role !== "admin") {
        throw new AuthorizationError(403, "forbidden", "Requires the admin role.");
      }
      reply.header("cache-control", "no-store");
      return {
        session: {
          kind: "user" as const,
          role: "admin" as const,
          user: {
            id: session.userId,
            email: session.email,
            name: session.name,
            role: "admin" as const,
            twoFactorEnabled: session.twoFactorEnabled,
            twoFactorVerified: Boolean(session.twoFactorVerifiedAt),
          },
        },
      };
    },
  );
};
