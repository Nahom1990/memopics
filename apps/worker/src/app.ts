import { REDACT_PATHS, resolveRequestId } from "@photobook/config/logger";
import Fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";

import { workerEnv } from "./env";

export interface BuildWorkerAppOptions {
  logger?: FastifyServerOptions["logger"];
}

export interface WorkerHealthPayload {
  status: "ok";
  service: "worker";
  version: string;
  timestamp: string;
  uptimeSeconds: number;
}

export function createWorkerHealthPayload(
  now: Date = new Date(),
  uptimeSeconds: number = Math.round(process.uptime()),
): WorkerHealthPayload {
  return {
    status: "ok",
    service: "worker",
    version: workerEnv.APP_VERSION,
    timestamp: now.toISOString(),
    uptimeSeconds,
  };
}

export async function buildWorkerApp(
  options: BuildWorkerAppOptions = {},
): Promise<FastifyInstance> {
  const logger: FastifyServerOptions["logger"] = options.logger ?? {
    level: workerEnv.LOG_LEVEL,
    redact: { paths: REDACT_PATHS, censor: "[redacted]" },
  };

  const app = Fastify({
    logger,
    genReqId: (request) => resolveRequestId(request.headers["x-request-id"]),
    trustProxy: false,
    bodyLimit: 1_048_576,
  });

  app.addHook("onRequest", async (request, reply) => {
    reply.header("x-request-id", request.id);
  });

  app.get("/health", async () => createWorkerHealthPayload());

  app.setNotFoundHandler((request, reply) => {
    void reply.status(404).header("content-type", "application/problem+json; charset=utf-8").send({
      type: "about:blank",
      title: "Not Found",
      status: 404,
      detail: "The requested resource does not exist.",
      instance: request.url,
      requestId: request.id,
    });
  });

  return app;
}
