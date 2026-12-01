#!/usr/bin/env node
import { createDatabase } from "./client";
import { seedDatabase } from "./seed";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL is required.");
}

const handle = createDatabase(connectionString);

try {
  const result = await seedDatabase(handle.db);
  process.stdout.write(
    `[seed] Upserted ${result.groups} groups, ${result.series} series, ${result.templates} templates, ${result.settings} settings.\n`,
  );
} finally {
  await handle.close();
}
