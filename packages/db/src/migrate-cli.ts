#!/usr/bin/env node
import { Pool } from "pg";

import { migrateDown, migrateUp, type MigrationClient } from "./migrate";

const direction = process.argv[2] === "down" ? "down" : "up";
const steps = Number(process.argv[3] ?? "1");

if (direction === "down" && (!Number.isInteger(steps) || steps < 1)) {
  throw new Error("Rollback steps must be a positive integer.");
}

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL is required.");
}

const pool = new Pool({ connectionString, max: 1 });
const client: MigrationClient = {
  query: async <T>(text: string, values?: unknown[]) =>
    (await pool.query(text, values)) as unknown as { rows: T[] },
  exec: async (sql: string) => pool.query(sql),
};

try {
  if (direction === "up") {
    const applied = await migrateUp(client);
    process.stdout.write(
      `${
        applied.length === 0
          ? "[db] No pending migrations."
          : `[db] Applied ${applied.length} migration(s): ${applied.map((file) => file.filename).join(", ")}`
      }\n`,
    );
  } else {
    const rolledBack = await migrateDown(client, steps);
    process.stdout.write(
      `${
        rolledBack.length === 0
          ? "[db] No migrations to roll back."
          : `[db] Rolled back ${rolledBack.length} migration(s): ${rolledBack.map((file) => file.filename).join(", ")}`
      }\n`,
    );
  }
} finally {
  await pool.end();
}
