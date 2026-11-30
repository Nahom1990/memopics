import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import { REDACT_PATHS, resolveRequestId } from "@photobook/config/logger";
import Fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";

import { env } from "./env";
import { registerErrorHandler } from "./errors";
import { healthRoutes } from "./routes/health";

export interface BuildAppOptions {
  logger?: FastifyServerOptions["logger"];
}

export async function buildApp(options: BuildAppOptions = {}): Promise<FastifyInstance> {
  const logger: FastifyServerOptions["logger"] =
    options.logger ??
    (env.NODE_ENV === "test"
      ? false
      : {
          level: env.LOG_LEVEL,
          redact: { paths: REDACT_PATHS, censor: "[redacted]" },
          ...(env.NODE_ENV === "development"
            ? {
                transport: {
                  target: "pino-pretty",
                  options: {
                    colorize: true,
                    translateTime: "SYS:standard",
                    ignore: "pid,hostname",
                  },
                },
              }
            : {}),
        });

  const app = Fastify({
    logger,
    genReqId: (request) => resolveRequestId(request.headers["x-request-id"]),
    trustProxy: env.TRUST_PROXY,
    bodyLimit: 1_048_576,
  });

  await app.register(helmet, {
    global: true,
    contentSecurityPolicy: false,
  });

  await app.register(cors, {
    origin: env.CORS_ORIGINS,
    credentials: true,
    methods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "accept",
      "authorization",
      "content-type",
      "if-match",
      "idempotency-key",
      "x-request-id",
    ],
    exposedHeaders: ["etag", "x-request-id"],
  });

  app.addHook("onRequest", async (request, reply) => {
    reply.header("x-request-id", request.id);
  });

  registerErrorHandler(app);

  await app.register(healthRoutes);

  return app;
}
