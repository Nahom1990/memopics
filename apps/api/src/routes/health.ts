import type { FastifyInstance } from "fastify";

import { env } from "../env";

export interface HealthPayload {
  status: "ok" | "degraded";
  service: string;
  version: string;
  timestamp: string;
  uptimeSeconds: number;
  checks: {
    database: "ok" | "not_configured" | "not_checked";
    valkey: "ok" | "not_configured" | "not_checked";
    storage: "ok" | "not_configured" | "not_checked";
  };
}

export function createHealthPayload(
  now: Date = new Date(),
  uptimeSeconds: number = Math.round(process.uptime()),
): HealthPayload {
  return {
    status: "ok",
    service: "api",
    version: env.APP_VERSION,
    timestamp: now.toISOString(),
    uptimeSeconds,
    // Connections are wired in Phase 1. Until then, report "not_checked" rather
    // than claiming healthy dependencies that have never been probed.
    checks: {
      database: "not_checked",
      valkey: "not_checked",
      storage: "not_checked",
    },
  };
}

export async function healthRoutes(app: FastifyInstance): Promise<void> {
  app.get("/health", async () => createHealthPayload());

  app.get("/ready", async (_request, reply) => {
    const payload = createHealthPayload();
    const checks = Object.values(payload.checks);
    const ready = checks.every((check) => check === "ok");

    return reply.status(ready ? 200 : 503).send({
      ...payload,
      status: ready ? "ok" : "degraded",
    });
  });
}
