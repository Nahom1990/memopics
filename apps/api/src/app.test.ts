import { afterEach, describe, expect, it } from "vitest";

import { buildApp } from "./app";
import { envSchema } from "./env";

const openApps: Awaited<ReturnType<typeof buildApp>>[] = [];

async function createApp() {
  const app = await buildApp({ logger: false });
  openApps.push(app);
  return app;
}

afterEach(async () => {
  await Promise.all(openApps.splice(0).map((app) => app.close()));
});

describe("health endpoints", () => {
  it("returns liveness with a request id", async () => {
    const app = await createApp();
    const response = await app.inject({ method: "GET", url: "/health" });

    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toContain("application/json");
    expect(response.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
    expect(response.json()).toMatchObject({
      status: "ok",
      service: "api",
      checks: {
        database: "not_checked",
        valkey: "not_checked",
        storage: "not_checked",
      },
    });
  });

  it("preserves a safe caller-provided request id", async () => {
    const app = await createApp();
    const response = await app.inject({
      method: "GET",
      url: "/health",
      headers: { "x-request-id": "req-12345678" },
    });

    expect(response.headers["x-request-id"]).toBe("req-12345678");
  });

  it("reports not ready until infrastructure is wired", async () => {
    const app = await createApp();
    const response = await app.inject({ method: "GET", url: "/ready" });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({ status: "degraded" });
  });

  it("sets security headers", async () => {
    const app = await createApp();
    const response = await app.inject({ method: "GET", url: "/health" });

    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expect(response.headers["x-frame-options"]).toBe("SAMEORIGIN");
  });

  it("builds with the default test logger", async () => {
    const app = await buildApp();
    openApps.push(app);
    const response = await app.inject({ method: "GET", url: "/health" });

    expect(response.statusCode).toBe(200);
  });

  it("accepts explicit logger options", async () => {
    const app = await buildApp({ logger: { level: "silent" } });
    openApps.push(app);
    const response = await app.inject({ method: "GET", url: "/health" });

    expect(response.statusCode).toBe(200);
  });
});

describe("problem details", () => {
  it("returns RFC 7807-shaped 404 responses", async () => {
    const app = await createApp();
    const response = await app.inject({ method: "GET", url: "/missing" });

    expect(response.statusCode).toBe(404);
    expect(response.headers["content-type"]).toContain("application/problem+json");
    expect(response.json()).toMatchObject({
      type: "about:blank",
      title: "Not Found",
      status: 404,
      instance: "/missing",
    });
    expect(response.json()).toHaveProperty("requestId");
  });
});

describe("env schema", () => {
  it("splits CORS origins and coerces the port", () => {
    const parsed = envSchema.parse({
      CORS_ORIGINS: "http://localhost:3000, https://preview.example.com",
      PORT: "4100",
    });

    expect(parsed.PORT).toBe(4100);
    expect(parsed.CORS_ORIGINS).toEqual(["http://localhost:3000", "https://preview.example.com"]);
  });

  it("rejects an invalid port", () => {
    expect(() => envSchema.parse({ PORT: "0" })).toThrow();
  });
});
