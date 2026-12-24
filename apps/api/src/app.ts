import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import multipart from "@fastify/multipart";
import rateLimit from "@fastify/rate-limit";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import type { Database } from "@photobook/db";
import { REDACT_PATHS, resolveRequestId } from "@photobook/config/logger";
import Fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";
import {
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
} from "fastify-type-provider-zod";

import { resolveDatabase } from "./db";
import { env } from "./env";
import { registerErrorHandler } from "./errors";
import { adminRoutes } from "./routes/admin";
import { adminAssetRoutes } from "./routes/admin-assets";
import { adminTemplatePackageRoutes } from "./routes/admin-template-packages";
import { adminTemplateRoutes } from "./routes/admin-templates";
import { adminPrintRoutes } from "./routes/admin-print";
import { adminPricingRoutes } from "./routes/admin-pricing";
import { authRoutes } from "./routes/auth";
import { catalogRoutes } from "./routes/catalog";
import { contentRoutes } from "./routes/content";
import { documentRoutes } from "./routes/documents";
import { eventRoutes } from "./routes/events";
import { healthRoutes } from "./routes/health";
import { preflightRoutes } from "./routes/preflight";
import { pricingRoutes } from "./routes/pricing";
import { orderRoutes } from "./routes/orders";
import { adminOrderRoutes } from "./routes/admin-orders";
import { projectRoutes } from "./routes/projects";
import { shareRoutes } from "./routes/share";
import { twoFactorRoutes } from "./routes/two-factor";
import { uploadRoutes } from "./routes/uploads";
import { closeQueues } from "./lib/queue";
import { syncPrintSettings } from "./lib/print-settings";

export interface BuildAppOptions {
  logger?: FastifyServerOptions["logger"];
  db?: Database | null;
  rateLimitMax?: number;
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
    bodyLimit: 6 * 1024 * 1024,
  });

  const database = resolveDatabase(options.db);
  app.decorate("db", database.db);
  await syncPrintSettings(database.db);
  app.addHook("onClose", async () => {
    await closeQueues();
    await database.close();
  });

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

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

  await app.register(rateLimit, {
    global: true,
    max: options.rateLimitMax ?? env.RATE_LIMIT_MAX,
    timeWindow: "1 minute",
    keyGenerator: (request) => request.ip,
  });

  await app.register(multipart, {
    limits: { fileSize: 250 * 1024 * 1024, files: 1, fields: 10 },
  });

  await app.register(swagger, {
    openapi: {
      openapi: "3.1.0",
      info: {
        title: "Luma API",
        version: env.APP_VERSION,
        description: "Catalog, content and session endpoints for the Luma photo book platform.",
      },
      servers: [{ url: "/", description: "Current origin" }],
      components: {
        securitySchemes: {
          sessionCookie: {
            type: "apiKey",
            in: "cookie",
            name: "authjs.session-token",
          },
          guestCookie: {
            type: "apiKey",
            in: "cookie",
            name: "luma_guest",
          },
        },
      },
    },
    transform: jsonSchemaTransform,
  });

  if (env.NODE_ENV !== "production") {
    await app.register(swaggerUi, { routePrefix: "/docs" });
  }

  app.addHook("onRequest", async (request, reply) => {
    reply.header("x-request-id", request.id);
  });

  registerErrorHandler(app);

  await app.register(healthRoutes);
  await app.register(catalogRoutes, { prefix: "/v1/catalog" });
  await app.register(contentRoutes, { prefix: "/v1" });
  await app.register(projectRoutes, { prefix: "/v1" });
  await app.register(documentRoutes, { prefix: "/v1" });
  await app.register(preflightRoutes, { prefix: "/v1" });
  await app.register(pricingRoutes, { prefix: "/v1" });
  await app.register(orderRoutes, { prefix: "/v1" });
  await app.register(shareRoutes, { prefix: "/v1" });
  await app.register(eventRoutes, { prefix: "/v1" });
  await app.register(uploadRoutes, { prefix: "/v1" });
  await app.register(authRoutes, { prefix: "/v1/auth" });
  await app.register(twoFactorRoutes, { prefix: "/v1/auth" });
  await app.register(adminRoutes, { prefix: "/v1/admin" });
  await app.register(adminTemplateRoutes, { prefix: "/v1/admin" });
  await app.register(adminPrintRoutes, { prefix: "/v1/admin" });
  await app.register(adminPricingRoutes, { prefix: "/v1/admin" });
  await app.register(adminOrderRoutes, { prefix: "/v1/admin" });
  await app.register(adminAssetRoutes, { prefix: "/v1/admin" });
  await app.register(adminTemplatePackageRoutes, { prefix: "/v1/admin" });

  app.get("/openapi.json", async () => app.swagger());

  return app;
}
