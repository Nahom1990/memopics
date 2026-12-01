import { pingDatabase } from "@photobook/db";
import type { FastifyInstance } from "fastify";

import { env } from "../env";

export type HealthCheckState = "ok" | "error" | "not_configured" | "not_checked";

export interface HealthPayload {
  status: "ok" | "degraded";
  service: string;
  version: string;
  timestamp: string;
  uptimeSeconds: number;
  checks: {
    database: HealthCheckState;
    valkey: HealthCheckState;
    storage: HealthCheckState;
  };
}

export function createHealthPayload(
  now: Date = new Date(),
  uptimeSeconds: number = Math.round(process.uptime()),
  checks: HealthPayload["checks"] = {
    database: "not_checked",
    valkey: "not_checked",
    storage: "not_checked",
  },
): HealthPayload {
  return {
    status: "ok",
    service: "api",
    version: env.APP_VERSION,
    timestamp: now.toISOString(),
    uptimeSeconds,
    checks,
  };
}

export async function healthRoutes(app: FastifyInstance): Promise<void> {
  app.get("/health", async () => createHealthPayload());

  app.get("/ready", async (_request, reply) => {
    let database: HealthCheckState = app.db ? "not_checked" : "not_configured";

    if (app.db) {
      try {
        await pingDatabase(app.db);
        database = "ok";
      } catch (error) {
        app.log.error({ err: error }, "database readiness check failed");
        database = "error";
      }
    }

    // Valkey, storage and queue wiring arrive in later phases. They are reported
    // explicitly but do not make this Phase 1 API unready.
    const checks: HealthPayload["checks"] = {
      database,
      valkey: "not_configured",
      storage: "not_configured",
    };
    const ready = database === "ok";
    const payload = createHealthPayload(new Date(), undefined, checks);

    return reply.status(ready ? 200 : 503).send({
      ...payload,
      status: ready ? "ok" : "degraded",
    });
  });
}
