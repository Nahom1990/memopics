import { getDatabase, type Database } from "@photobook/db";

export interface ResolvedDatabase {
  db: Database | null;
  close: () => Promise<void>;
}

export function resolveDatabase(injected?: Database | null): ResolvedDatabase {
  if (injected) {
    return { db: injected, close: async () => undefined };
  }

  if (!process.env.DATABASE_URL) {
    return { db: null, close: async () => undefined };
  }

  const handle = getDatabase();
  return { db: handle.db, close: handle.close };
}
