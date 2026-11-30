import { afterEach, describe, expect, it } from "vitest";

import { buildWorkerApp } from "./app";

const openApps: Awaited<ReturnType<typeof buildWorkerApp>>[] = [];

async function createApp() {
  const app = await buildWorkerApp({ logger: false });
  openApps.push(app);
  return app;
}

afterEach(async () => {
  await Promise.all(openApps.splice(0).map((app) => app.close()));
});

describe("worker health", () => {
  it("returns liveness with a request id", async () => {
    const app = await createApp();
    const response = await app.inject({ method: "GET", url: "/health" });

    expect(response.statusCode).toBe(200);
    expect(response.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
    expect(response.json()).toMatchObject({
      status: "ok",
      service: "worker",
    });
  });

  it("returns problem details for unknown routes", async () => {
    const app = await createApp();
    const response = await app.inject({ method: "GET", url: "/jobs/missing" });

    expect(response.statusCode).toBe(404);
    expect(response.headers["content-type"]).toContain("application/problem+json");
  });

  it("builds with the default logger configuration", async () => {
    const app = await buildWorkerApp();
    openApps.push(app);
    const response = await app.inject({ method: "GET", url: "/health" });

    expect(response.statusCode).toBe(200);
  });

  it("builds with explicit logger options", async () => {
    const app = await buildWorkerApp({ logger: { level: "silent" } });
    openApps.push(app);
    const response = await app.inject({ method: "GET", url: "/health" });

    expect(response.statusCode).toBe(200);
  });
});
