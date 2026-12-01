import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";

import { createDatabase, type Database } from "./client";
import { migrateUp, type MigrationClient } from "./migrate";
import { schema } from "./schema";

export interface TestDatabase {
  db: Database;
  client: MigrationClient;
  reset: () => Promise<void>;
  close: () => Promise<void>;
}

function migrationClientForPglite(pglite: PGlite): MigrationClient {
  return {
    query: async <T>(text: string, values?: unknown[]) =>
      (await pglite.query(text, values)) as unknown as { rows: T[] },
    exec: async (sql: string) => pglite.exec(sql),
  };
}

async function resetSchema(client: MigrationClient): Promise<void> {
  await client.exec("DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;");
}

/**
 * Integration tests use a real PostgreSQL engine. Docker/testcontainers is used
 * when TEST_USE_TESTCONTAINERS=true and a daemon is available; otherwise the
 * embedded PGlite engine runs the same SQL migrations in-process.
 */
export async function createTestDatabase(): Promise<TestDatabase> {
  if (process.env.TEST_USE_TESTCONTAINERS === "true") {
    const { PostgreSqlContainer } = await import("@testcontainers/postgresql");
    const container = await new PostgreSqlContainer("postgres:16-alpine")
      .withDatabase("luma_test")
      .withUsername("luma")
      .withPassword("luma_test")
      .start();
    const handle = createDatabase(container.getConnectionUri());
    const client: MigrationClient = {
      query: async <T>(text: string, values?: unknown[]) =>
        (await handle.pool.query(text, values)) as unknown as { rows: T[] },
      exec: async (sql: string) => handle.pool.query(sql),
    };
    await migrateUp(client);

    return {
      db: handle.db,
      client,
      reset: async () => {
        await resetSchema(client);
        await migrateUp(client);
      },
      close: async () => {
        await handle.close();
        await container.stop();
      },
    };
  }

  const pglite = new PGlite();
  await pglite.waitReady;
  const client = migrationClientForPglite(pglite);
  await migrateUp(client);
  const db = drizzle(pglite, { schema });

  return {
    db: db as unknown as Database,
    client,
    reset: async () => {
      await resetSchema(client);
      await migrateUp(client);
    },
    close: async () => {
      await pglite.close();
    },
  };
}
