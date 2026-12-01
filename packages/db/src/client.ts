import { drizzle } from "drizzle-orm/node-postgres";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { Pool } from "pg";

import { schema, type DatabaseSchema } from "./schema";

export type Database = PgDatabase<PgQueryResultHKT, DatabaseSchema>;

export interface DatabaseHandle {
  db: Database;
  pool: Pool;
  close: () => Promise<void>;
}

export function createDatabase(connectionString: string): DatabaseHandle {
  const pool = new Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });
  const db = drizzle(pool, { schema });

  return {
    db,
    pool,
    close: async () => {
      await pool.end();
    },
  };
}

let singleton: DatabaseHandle | undefined;

/** Lazy singleton for Next.js route handlers and the Fastify process. */
export function getDatabase(): DatabaseHandle {
  if (singleton) {
    return singleton;
  }

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is required to connect to PostgreSQL.");
  }

  singleton = createDatabase(connectionString);
  return singleton;
}

export async function pingDatabase(db: Database): Promise<void> {
  await db.execute("select 1");
}
