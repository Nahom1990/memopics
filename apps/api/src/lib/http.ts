import type { Database } from "@photobook/db";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

export class HttpError extends Error {
  readonly statusCode: number;
  readonly details: Record<string, unknown> | undefined;

  constructor(statusCode: number, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "HttpError";
    this.statusCode = statusCode;
    this.details = details;
  }
}

export function requireDatabase(app: FastifyInstance): Database {
  if (!app.db) {
    throw new HttpError(503, "Database is not configured.");
  }
  return app.db;
}

const cursorSchema = z.object({
  sortOrder: z.number().int(),
  id: z.string().min(1),
});

export interface CatalogCursor {
  sortOrder: number;
  id: string;
}

export function decodeCursor(cursor: string): CatalogCursor {
  try {
    const parsed = cursorSchema.parse(
      JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")),
    );
    return parsed;
  } catch {
    throw new HttpError(400, "Invalid catalog cursor.");
  }
}

export function encodeCursor(cursor: CatalogCursor): string {
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}
