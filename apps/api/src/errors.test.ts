import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";

import { registerErrorHandler } from "./errors";

const apps: FastifyInstance[] = [];

async function createErrorApp(): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });

  app.addHook("onRequest", async (request, reply) => {
    reply.header("x-request-id", request.id);
  });

  registerErrorHandler(app);

  app.get("/zod", async () => {
    const result = z.object({ email: z.email() }).safeParse({ email: "not-an-email" });
    if (!result.success) throw result.error;
    return { ok: true };
  });

  app.get("/validation", async () => {
    const error = new Error("validation failed") as FastifyError;
    error.statusCode = 400;
    error.validation = [
      {
        instancePath: "/name",
        schemaPath: "#/properties/name",
        keyword: "required",
        params: {},
        message: "is required",
      },
    ];
    throw error;
  });

  app.get("/rate-limited", async () => {
    const error = new Error("Slow down") as FastifyError;
    error.statusCode = 429;
    throw error;
  });

  app.get("/boom", async () => {
    throw new Error("database exploded");
  });

  apps.push(app);
  return app;
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

describe("error handler", () => {
  it("maps Zod failures to a 400 problem with field errors", async () => {
    const app = await createErrorApp();
    const response = await app.inject({ method: "GET", url: "/zod" });

    expect(response.statusCode).toBe(400);
    expect(response.headers["content-type"]).toContain("application/problem+json");
    expect(response.json()).toMatchObject({
      title: "Bad Request",
      status: 400,
      errors: [{ path: "email" }],
    });
  });

  it("maps Fastify validation results to a 400 problem", async () => {
    const app = await createErrorApp();
    const response = await app.inject({ method: "GET", url: "/validation" });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      errors: [{ path: "/name", message: "is required" }],
    });
  });

  it("preserves known 4xx statuses without leaking internals", async () => {
    const app = await createErrorApp();
    const response = await app.inject({ method: "GET", url: "/rate-limited" });

    expect(response.statusCode).toBe(429);
    expect(response.json()).toMatchObject({
      title: "Too Many Requests",
      detail: "Slow down",
    });
  });

  it("hides 5xx details and keeps a traceable request id", async () => {
    const app = await createErrorApp();
    const response = await app.inject({ method: "GET", url: "/boom" });

    expect(response.statusCode).toBe(500);
    expect(response.json()).toMatchObject({
      title: "Internal Server Error",
      status: 500,
      detail: "An unexpected error occurred. The request id can be used to trace it.",
    });
    expect(response.json().requestId).toBeTruthy();
    expect(response.json().detail).not.toContain("database exploded");
  });
});
