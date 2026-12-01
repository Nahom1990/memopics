import { afterEach, describe, expect, it } from "vitest";

import { createTestApp, signInUser, type TestApp } from "./test-helpers";

const apps: TestApp[] = [];

async function testApp() {
  const app = await createTestApp();
  apps.push(app);
  return app;
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

describe("auth and authorization API", () => {
  it("creates an HttpOnly guest cookie and reuses it", async () => {
    const { app } = await testApp();
    const created = await app.inject({ method: "POST", url: "/v1/auth/guest" });
    expect(created.statusCode).toBe(201);
    expect(created.headers["set-cookie"]).toContain("luma_guest=");
    expect(created.headers["set-cookie"]).toContain("HttpOnly");
    expect(created.headers["set-cookie"]).toContain("SameSite=Lax");

    const cookie = String(created.headers["set-cookie"]).split(";")[0]!;
    const reused = await app.inject({
      method: "POST",
      url: "/v1/auth/guest",
      headers: { cookie },
    });
    expect(reused.statusCode).toBe(200);
    expect(reused.json().created).toBe(false);

    const session = await app.inject({
      method: "GET",
      url: "/v1/auth/session",
      headers: { cookie },
    });
    expect(session.statusCode).toBe(200);
    expect(session.json().session).toMatchObject({ kind: "guest", role: "guest" });
  });

  it("resolves a signed-in session and claims a guest", async () => {
    const { app, database } = await testApp();
    const guest = await app.inject({ method: "POST", url: "/v1/auth/guest" });
    const guestCookie = String(guest.headers["set-cookie"]).split(";")[0]!;
    const { cookie, userId } = await signInUser(database, { email: "claim@luma.test" });

    const session = await app.inject({
      method: "GET",
      url: "/v1/auth/session",
      headers: { cookie },
    });
    expect(session.json().session).toMatchObject({
      kind: "user",
      role: "customer",
      user: { id: userId, email: "claim@luma.test" },
    });

    const claimed = await app.inject({
      method: "POST",
      url: "/v1/auth/guest/claim",
      headers: { cookie: `${cookie}; ${guestCookie}` },
    });
    expect(claimed.statusCode).toBe(200);
    expect(claimed.json()).toEqual({ claimed: true });

    const again = await app.inject({
      method: "POST",
      url: "/v1/auth/guest/claim",
      headers: { cookie: `${cookie}; ${guestCookie}` },
    });
    expect(again.json()).toEqual({ claimed: false });
  });

  it("requires authentication to claim a guest", async () => {
    const { app } = await testApp();
    const guest = await app.inject({ method: "POST", url: "/v1/auth/guest" });
    const guestCookie = String(guest.headers["set-cookie"]).split(";")[0]!;
    const response = await app.inject({
      method: "POST",
      url: "/v1/auth/guest/claim",
      headers: { cookie: guestCookie },
    });
    expect(response.statusCode).toBe(401);
  });

  it("returns anonymous sessions without cookies", async () => {
    const { app } = await testApp();
    const response = await app.inject({ method: "GET", url: "/v1/auth/session" });
    expect(response.json()).toEqual({ session: { kind: "anonymous", role: "guest" } });
  });

  it("enforces guest < customer < designer < admin", async () => {
    const { app, database } = await testApp();
    const customer = await signInUser(database, { role: "customer" });
    const admin = await signInUser(database, { role: "admin" });
    const adminWith2fa = await signInUser(database, {
      role: "admin",
      twoFactorEnabled: true,
    });

    const anonymous = await app.inject({ method: "GET", url: "/v1/auth/admin-check" });
    expect(anonymous.statusCode).toBe(401);

    const forbidden = await app.inject({
      method: "GET",
      url: "/v1/auth/admin-check",
      headers: { cookie: customer.cookie },
    });
    expect(forbidden.statusCode).toBe(403);

    const needsTwoFactor = await app.inject({
      method: "GET",
      url: "/v1/auth/admin-check",
      headers: { cookie: admin.cookie },
    });
    expect(needsTwoFactor.statusCode).toBe(403);
    expect(needsTwoFactor.json().detail).toContain("two-factor");

    const allowed = await app.inject({
      method: "GET",
      url: "/v1/auth/admin-check",
      headers: { cookie: adminWith2fa.cookie },
    });
    expect(allowed.statusCode).toBe(200);
    expect(allowed.json()).toEqual({ ok: true, role: "admin" });
  });

  it("protects the admin whoami route", async () => {
    const { app, database } = await testApp();
    const customer = await signInUser(database, { role: "customer" });
    const admin = await signInUser(database, { role: "admin", twoFactorEnabled: true });

    expect((await app.inject({ url: "/v1/admin/whoami" })).statusCode).toBe(401);
    expect(
      (
        await app.inject({
          url: "/v1/admin/whoami",
          headers: { cookie: customer.cookie },
        })
      ).statusCode,
    ).toBe(403);

    const allowed = await app.inject({
      url: "/v1/admin/whoami",
      headers: { cookie: admin.cookie },
    });
    expect(allowed.statusCode).toBe(200);
    expect(allowed.json().user).toMatchObject({ role: "admin", twoFactorEnabled: true });
  });

  it("rate limits guest creation", async () => {
    const { app } = await testApp();
    let lastStatus = 0;
    for (let index = 0; index < 11; index += 1) {
      const response = await app.inject({ method: "POST", url: "/v1/auth/guest" });
      lastStatus = response.statusCode;
    }
    expect(lastStatus).toBe(429);
  });
});

describe("readiness and OpenAPI", () => {
  it("reports ready when PostgreSQL responds", async () => {
    const { app } = await testApp();
    const response = await app.inject({ method: "GET", url: "/ready" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      status: "ok",
      checks: { database: "ok", valkey: "not_configured", storage: "not_configured" },
    });
  });

  it("publishes a complete OpenAPI document without secrets", async () => {
    const { app } = await testApp();
    const response = await app.inject({ method: "GET", url: "/openapi.json" });
    expect(response.statusCode).toBe(200);
    const document = response.json();
    expect(document.openapi).toBe("3.1.0");
    expect(Object.keys(document.paths)).toEqual(
      expect.arrayContaining([
        "/health",
        "/ready",
        "/v1/catalog/groups",
        "/v1/catalog/series",
        "/v1/catalog/templates",
        "/v1/catalog/templates/{slug}",
        "/v1/content",
        "/v1/auth/session",
        "/v1/auth/guest",
        "/v1/auth/guest/claim",
        "/v1/admin/whoami",
      ]),
    );
    const serialized = JSON.stringify(document);
    expect(serialized).not.toContain("dev-only-change-me");
    expect(serialized).not.toContain("luma_dev");
  });
});
