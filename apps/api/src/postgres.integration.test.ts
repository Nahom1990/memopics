import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { createDatabase, type DatabaseHandle } from "@photobook/db";
import { migrateUp, type MigrationClient } from "@photobook/db/migrate";
import { seedDatabase } from "@photobook/db/seed";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "./app";

const enabled = process.env.RUN_POSTGRES_INTEGRATION === "true";

describe.skipIf(!enabled)("API against real PostgreSQL", () => {
  let container: Awaited<ReturnType<PostgreSqlContainer["start"]>>;
  let handle: DatabaseHandle;
  let app: FastifyInstance;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:16-alpine")
      .withDatabase("luma_api_integration")
      .withUsername("luma")
      .withPassword("luma_api_integration")
      .start();
    handle = createDatabase(container.getConnectionUri());
    const client: MigrationClient = {
      query: async <T>(text: string, values?: unknown[]) =>
        (await handle.pool.query(text, values)) as unknown as { rows: T[] },
      exec: async (sql: string) => handle.pool.query(sql),
    };
    await migrateUp(client);
    await seedDatabase(handle.db);
    app = await buildApp({ logger: false, db: handle.db });
    await app.ready();
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await handle?.close();
    await container?.stop();
  }, 60_000);

  it("serves filtered catalog data from real PostgreSQL", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/v1/catalog/templates?group=travel",
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ total: 13 });
  });
});
