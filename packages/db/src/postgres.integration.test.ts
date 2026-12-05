import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createDatabase, type DatabaseHandle } from "./client";
import { migrateDown, migrateUp, type MigrationClient } from "./migrate";
import { seedDatabase } from "./seed";

const enabled = process.env.RUN_POSTGRES_INTEGRATION === "true";

describe.skipIf(!enabled)("real PostgreSQL integration", () => {
  let container: Awaited<ReturnType<PostgreSqlContainer["start"]>>;
  let handle: DatabaseHandle;
  let client: MigrationClient;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:16-alpine")
      .withDatabase("luma_integration")
      .withUsername("luma")
      .withPassword("luma_integration")
      .start();
    handle = createDatabase(container.getConnectionUri());
    client = {
      query: async <T>(text: string, values?: unknown[]) =>
        (await handle.pool.query(text, values)) as unknown as { rows: T[] },
      exec: async (sql: string) => handle.pool.query(sql),
    };
    await migrateUp(client);
  }, 120_000);

  afterAll(async () => {
    await handle?.close();
    await container?.stop();
  }, 60_000);

  it("applies migrations, seeds and rolls back on PostgreSQL 16", async () => {
    const result = await seedDatabase(handle.db);
    expect(result).toMatchObject({ groups: 18, series: 14, templates: 31 });

    const count = await client.query<{ total: string }>(
      "SELECT count(*)::text AS total FROM templates",
    );
    expect(count.rows[0]?.total).toBe("31");

    const uuid = await client.query<{ id: string }>("SELECT luma_uuidv7() AS id");
    expect(uuid.rows[0]?.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab]/);

    await migrateDown(client, 3);
    const tables = await client.query<{ users: string | null }>(
      "SELECT to_regclass('public.users')::text AS users",
    );
    expect(tables.rows[0]?.users).toBeNull();
  });
});
