import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export interface MigrationClient {
  query: <T = Record<string, unknown>>(text: string, values?: unknown[]) => Promise<{ rows: T[] }>;
  exec: (sql: string) => Promise<unknown>;
}

export interface MigrationFile {
  version: string;
  name: string;
  filename: string;
  sql: string;
}

const migrationsDirectory = join(dirname(fileURLToPath(import.meta.url)), "..", "migrations");

const filenamePattern = /^(\d{4})_([a-z0-9_]+)\.(up|down)\.sql$/;

async function readMigrationFiles(
  direction: "up" | "down",
  directory: string,
): Promise<MigrationFile[]> {
  const entries = await readdir(directory);
  const files: MigrationFile[] = [];

  for (const filename of entries) {
    const match = filenamePattern.exec(filename);
    if (!match || match[3] !== direction) {
      continue;
    }
    const [, version, name] = match;
    if (!version || !name) {
      continue;
    }
    files.push({
      version,
      name,
      filename,
      sql: await readFile(join(directory, filename), "utf8"),
    });
  }

  return files.sort((left, right) => left.version.localeCompare(right.version));
}

export async function ensureMigrationsTable(client: MigrationClient): Promise<void> {
  await client.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version text PRIMARY KEY,
      name text NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now()
    );
  `);
}

export async function getAppliedVersions(client: MigrationClient): Promise<Set<string>> {
  const result = await client.query<{ version: string }>(
    "SELECT version FROM schema_migrations ORDER BY version",
  );
  return new Set(result.rows.map((row) => row.version));
}

export async function migrateUp(
  client: MigrationClient,
  directory: string = migrationsDirectory,
): Promise<MigrationFile[]> {
  await ensureMigrationsTable(client);
  const applied = await getAppliedVersions(client);
  const files = await readMigrationFiles("up", directory);
  const newlyApplied: MigrationFile[] = [];

  for (const file of files) {
    if (applied.has(file.version)) {
      continue;
    }

    await client.exec("BEGIN");
    try {
      await client.exec(file.sql);
      await client.query("INSERT INTO schema_migrations (version, name) VALUES ($1, $2)", [
        file.version,
        file.name,
      ]);
      await client.exec("COMMIT");
      newlyApplied.push(file);
    } catch (error) {
      await client.exec("ROLLBACK");
      throw error;
    }
  }

  return newlyApplied;
}

export async function migrateDown(
  client: MigrationClient,
  steps = 1,
  directory: string = migrationsDirectory,
): Promise<MigrationFile[]> {
  await ensureMigrationsTable(client);
  const result = await client.query<{ version: string; name: string }>(
    "SELECT version, name FROM schema_migrations ORDER BY version DESC LIMIT $1",
    [steps],
  );
  const downFiles = await readMigrationFiles("down", directory);
  const byVersion = new Map(downFiles.map((file) => [file.version, file]));
  const rolledBack: MigrationFile[] = [];

  for (const row of result.rows) {
    const file = byVersion.get(row.version);
    if (!file) {
      throw new Error(`Missing down migration for version ${row.version}.`);
    }

    await client.exec("BEGIN");
    try {
      await client.exec(file.sql);
      await client.query("DELETE FROM schema_migrations WHERE version = $1", [file.version]);
      await client.exec("COMMIT");
      rolledBack.push(file);
    } catch (error) {
      await client.exec("ROLLBACK");
      throw error;
    }
  }

  return rolledBack;
}
