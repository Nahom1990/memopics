import type { Database } from "@photobook/db";

declare module "fastify" {
  interface FastifyInstance {
    db: Database | null;
  }
}
