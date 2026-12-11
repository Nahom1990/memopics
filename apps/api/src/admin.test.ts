import {
  encryptTwoFactorSecret,
  generateOpaqueToken,
  generateTotpCode,
  generateTwoFactorSecret,
  hashOpaqueToken,
} from "@photobook/auth";
import { adminInvitations, sessions, twoFactorRecoveryCodes, users } from "@photobook/db/schema";
import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";

import { createTestApp, signInUser, type TestApp } from "./test-helpers";

const apps: TestApp[] = [];
const origin = "http://localhost:3000";

async function testApp() {
  const app = await createTestApp();
  apps.push(app);
  return app;
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

async function sessionFor(
  database: TestApp["database"],
  userId: string,
  options: { twoFactorVerifiedAt?: Date | null; lastSeenAt?: Date } = {},
): Promise<string> {
  const token = generateOpaqueToken(32);
  await database.db.insert(sessions).values({
    sessionToken: token,
    userId,
    expires: new Date(Date.now() + 60 * 60 * 1000),
    lastSeenAt: options.lastSeenAt ?? new Date(),
    twoFactorVerifiedAt: options.twoFactorVerifiedAt ?? null,
  });
  return `authjs.session-token=${token}`;
}

function jsonHeaders(cookie: string, extra: Record<string, string> = {}) {
  return {
    cookie,
    origin,
    "content-type": "application/json",
    ...extra,
  };
}

function originHeaders(cookie: string): Record<string, string> {
  return { cookie, origin };
}

describe("admin authorization and user management", () => {
  it("rejects customers and designers from admin APIs", async () => {
    const { app, database } = await testApp();
    const customer = await signInUser(database, { role: "customer" });
    const designer = await signInUser(database, {
      role: "designer",
      twoFactorEnabled: true,
    });

    const anonymous = await app.inject({ method: "GET", url: "/v1/admin/users" });
    expect(anonymous.statusCode).toBe(401);

    const customerResponse = await app.inject({
      method: "GET",
      url: "/v1/admin/users",
      headers: { cookie: customer.cookie },
    });
    expect(customerResponse.statusCode).toBe(403);

    const designerResponse = await app.inject({
      method: "GET",
      url: "/v1/admin/users",
      headers: { cookie: designer.cookie },
    });
    expect(designerResponse.statusCode).toBe(403);
  });

  it("lists, invites, accepts, promotes and audits users", async () => {
    const { app, database } = await testApp();
    const admin = await signInUser(database, { role: "admin", twoFactorEnabled: true });

    const list = await app.inject({
      method: "GET",
      url: "/v1/admin/users",
      headers: { cookie: admin.cookie },
    });
    expect(list.statusCode).toBe(200);
    expect(list.json().items).toHaveLength(1);

    const invite = await app.inject({
      method: "POST",
      url: "/v1/admin/invitations",
      headers: jsonHeaders(admin.cookie),
      payload: { email: "designer@luma.test", role: "designer" },
    });
    expect(invite.statusCode).toBe(201);
    expect(invite.json()).toMatchObject({ email: "designer@luma.test", role: "designer" });

    const [invitation] = await database.db
      .select()
      .from(adminInvitations)
      .where(eq(adminInvitations.email, "designer@luma.test"));
    expect(invitation?.tokenHash).not.toContain("designer");

    const invited = await signInUser(database, {
      email: "designer@luma.test",
      role: "customer",
    });
    const token = generateOpaqueToken(32);
    await database.db
      .update(adminInvitations)
      .set({ tokenHash: hashOpaqueToken(token) })
      .where(eq(adminInvitations.id, invitation!.id));

    const accepted = await app.inject({
      method: "POST",
      url: "/v1/admin/invitations/accept",
      headers: jsonHeaders(invited.cookie),
      payload: { token },
    });
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json()).toEqual({ role: "designer" });

    const [promoted] = await database.db.select().from(users).where(eq(users.id, invited.userId));
    expect(promoted?.role).toBe("designer");

    const audit = await app.inject({
      method: "GET",
      url: "/v1/admin/audit?action=admin.invite.accept",
      headers: { cookie: admin.cookie },
    });
    expect(audit.statusCode).toBe(200);
    expect(audit.json().items[0].metadata.requestId).toBeTruthy();
  });

  it("protects the last admin and writes before/after summaries", async () => {
    const { app, database } = await testApp();
    const admin = await signInUser(database, { role: "admin", twoFactorEnabled: true });
    const customer = await signInUser(database, { role: "customer" });

    const demote = await app.inject({
      method: "PATCH",
      url: `/v1/admin/users/${admin.userId}`,
      headers: jsonHeaders(admin.cookie),
      payload: { role: "customer" },
    });
    expect(demote.statusCode).toBe(409);

    const promote = await app.inject({
      method: "PATCH",
      url: `/v1/admin/users/${customer.userId}`,
      headers: jsonHeaders(admin.cookie),
      payload: { role: "designer" },
    });
    expect(promote.statusCode).toBe(200);
    expect(promote.json().role).toBe("designer");

    const audit = await app.inject({
      method: "GET",
      url: "/v1/admin/audit?action=admin.user.update",
      headers: { cookie: admin.cookie },
    });
    expect(audit.json().items[0].metadata.before).toEqual({
      role: "customer",
      disabled: false,
    });
    expect(audit.json().items[0].metadata.after).toEqual({
      role: "designer",
      disabled: false,
    });
  });

  it("rejects cross-site mutations and stale step-ups", async () => {
    const { app, database } = await testApp();
    const admin = await signInUser(database, { role: "admin", twoFactorEnabled: true });
    const stale = await signInUser(database, {
      role: "admin",
      twoFactorEnabled: true,
      twoFactorVerifiedAt: new Date(Date.now() - 60 * 60 * 1000),
    });

    const crossSite = await app.inject({
      method: "POST",
      url: "/v1/admin/invitations",
      headers: jsonHeaders(admin.cookie, { origin: "https://evil.example" }),
      payload: { email: "x@luma.test", role: "designer" },
    });
    expect(crossSite.statusCode).toBe(403);

    const staleResponse = await app.inject({
      method: "POST",
      url: `/v1/admin/users/${admin.userId}/reset-2fa`,
      headers: originHeaders(stale.cookie),
    });
    expect(staleResponse.statusCode).toBe(403);
    expect(staleResponse.json().detail).toContain("fresh");
  });

  it("rejects disabled accounts immediately", async () => {
    const { app, database } = await testApp();
    const disabled = await signInUser(database, { role: "customer", disabled: true });
    const response = await app.inject({
      method: "GET",
      url: "/v1/auth/session",
      headers: { cookie: disabled.cookie },
    });
    expect(response.json().session).toEqual({ kind: "anonymous", role: "guest" });
  });

  it("drops an idle admin session", async () => {
    const { app, database } = await testApp();
    const admin = await signInUser(database, { role: "admin", twoFactorEnabled: true });
    await database.db
      .update(sessions)
      .set({ lastSeenAt: new Date(Date.now() - 2 * 60 * 60 * 1000) })
      .where(eq(sessions.userId, admin.userId));

    const response = await app.inject({
      method: "GET",
      url: "/v1/admin/users",
      headers: { cookie: admin.cookie },
    });
    expect(response.statusCode).toBe(401);
  });
});

describe("admin 2FA", () => {
  it("enrols TOTP, returns recovery codes once, verifies and resets", async () => {
    const { app, database } = await testApp();
    const admin = await signInUser(database, { role: "admin" });

    const enrol = await app.inject({
      method: "POST",
      url: "/v1/auth/2fa/enrol",
      headers: originHeaders(admin.cookie),
    });
    expect(enrol.statusCode).toBe(200);
    const secret = enrol.json().secret as string;
    expect(enrol.json().otpauthUrl).toContain("otpauth://totp/");

    const repeated = await app.inject({
      method: "POST",
      url: "/v1/auth/2fa/enrol",
      headers: originHeaders(admin.cookie),
    });
    expect(repeated.statusCode).toBe(200);
    expect(repeated.json().secret).toBe(secret);

    const code = generateTotpCode(secret, Date.now());
    const verified = await app.inject({
      method: "POST",
      url: "/v1/auth/2fa/enrol/verify",
      headers: jsonHeaders(admin.cookie),
      payload: { code },
    });
    expect(verified.statusCode).toBe(200);
    const recoveryCodes = verified.json().recoveryCodes as string[];
    expect(recoveryCodes).toHaveLength(10);

    const [row] = await database.db.select().from(users).where(eq(users.id, admin.userId));
    expect(row?.twoFactorEnabled).toBe(true);
    expect(row?.twoFactorSecret).not.toContain(secret);
    expect(
      await database.db
        .select()
        .from(twoFactorRecoveryCodes)
        .where(eq(twoFactorRecoveryCodes.userId, admin.userId)),
    ).toHaveLength(10);

    const whoami = await app.inject({
      method: "GET",
      url: "/v1/admin/whoami",
      headers: { cookie: admin.cookie },
    });
    expect(whoami.statusCode).toBe(200);

    const freshSession = await sessionFor(database, admin.userId);
    const recovery = await app.inject({
      method: "POST",
      url: "/v1/auth/2fa/verify",
      headers: jsonHeaders(freshSession),
      payload: { code: recoveryCodes[0], method: "recovery" },
    });
    expect(recovery.statusCode).toBe(200);
    expect(recovery.json().method).toBe("recovery");
    expect(recovery.json().remainingRecoveryCodes).toBe(9);

    const reuse = await app.inject({
      method: "POST",
      url: "/v1/auth/2fa/verify",
      headers: jsonHeaders(freshSession),
      payload: { code: recoveryCodes[0], method: "recovery" },
    });
    expect(reuse.statusCode).toBe(401);

    const reset = await app.inject({
      method: "POST",
      url: `/v1/admin/users/${admin.userId}/reset-2fa`,
      headers: originHeaders(admin.cookie),
    });
    expect(reset.statusCode).toBe(200);
    const [resetRow] = await database.db.select().from(users).where(eq(users.id, admin.userId));
    expect(resetRow?.twoFactorEnabled).toBe(false);
    expect(resetRow?.twoFactorSecret).toBeNull();
    expect(
      await database.db
        .select()
        .from(twoFactorRecoveryCodes)
        .where(eq(twoFactorRecoveryCodes.userId, admin.userId)),
    ).toHaveLength(0);
  });

  it("locks out repeated bad codes with backoff", async () => {
    const { app, database } = await testApp();
    const admin = await signInUser(database, { role: "admin" });
    const secret = generateTwoFactorSecret();
    await database.db
      .update(users)
      .set({
        twoFactorEnabled: true,
        twoFactorSecret: encryptTwoFactorSecret(
          secret,
          "test-only-auth-secret-at-least-32-characters",
        ),
      })
      .where(eq(users.id, admin.userId));
    const cookie = await sessionFor(database, admin.userId);

    for (let index = 0; index < 5; index += 1) {
      const response = await app.inject({
        method: "POST",
        url: "/v1/auth/2fa/verify",
        headers: jsonHeaders(cookie),
        payload: { code: "000000" },
      });
      expect(response.statusCode).toBe(401);
    }

    const locked = await app.inject({
      method: "POST",
      url: "/v1/auth/2fa/verify",
      headers: jsonHeaders(cookie),
      payload: { code: "000000" },
    });
    expect(locked.statusCode).toBe(429);
    expect(locked.headers["retry-after"]).toBeTruthy();
  });

  it("does not expose a user's secret through the status route", async () => {
    const { app, database } = await testApp();
    const admin = await signInUser(database, { role: "admin" });
    const secret = generateTwoFactorSecret();
    await database.db
      .update(users)
      .set({
        twoFactorEnabled: true,
        twoFactorSecret: encryptTwoFactorSecret(
          secret,
          "test-only-auth-secret-at-least-32-characters",
        ),
      })
      .where(eq(users.id, admin.userId));
    const cookie = await sessionFor(database, admin.userId);

    const status = await app.inject({
      method: "GET",
      url: "/v1/auth/2fa/status",
      headers: { cookie },
    });
    expect(status.statusCode).toBe(200);
    expect(JSON.stringify(status.json())).not.toContain(secret);
  });
});

describe("admin dashboard", () => {
  it("returns catalog counts and recent activity", async () => {
    const { app, database } = await testApp();
    const admin = await signInUser(database, { role: "admin", twoFactorEnabled: true });
    const response = await app.inject({
      method: "GET",
      url: "/v1/admin/dashboard",
      headers: { cookie: admin.cookie },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().templateStatus.published).toBeGreaterThan(0);
    expect(Array.isArray(response.json().needsAttention)).toBe(true);
  });
});
