import type { Database } from "@photobook/db";
import { idempotencyKeys } from "@photobook/db/schema";
import { and, eq } from "drizzle-orm";
import { createHash } from "node:crypto";
import type { FastifyReply, FastifyRequest } from "fastify";

import { HttpError } from "./http";

const TTL_MS = 24 * 60 * 60 * 1000;

export interface IdempotentResult<T> {
  status: number;
  body: T;
}

function headerValue(request: FastifyRequest): string {
  const value = request.headers["idempotency-key"];
  const key = Array.isArray(value) ? value[0] : value;
  if (!key || key.length < 8 || key.length > 200) {
    throw new HttpError(400, "Send an Idempotency-Key header between 8 and 200 characters.");
  }
  return key;
}

/**
 * Minimal database-backed idempotency for side-effecting creates. Concurrent
 * duplicates with the same key and a different payload are rejected.
 */
export async function withIdempotency<T>(
  request: FastifyRequest,
  reply: FastifyReply,
  db: Database,
  scope: string,
  handler: () => Promise<IdempotentResult<T>>,
): Promise<T | undefined> {
  const key = headerValue(request);
  const requestHash = createHash("sha256")
    .update(JSON.stringify({ body: request.body ?? null, url: request.url }))
    .digest("hex");

  const [existing] = await db
    .select()
    .from(idempotencyKeys)
    .where(and(eq(idempotencyKeys.key, key), eq(idempotencyKeys.scope, scope)))
    .limit(1);

  if (existing) {
    if (existing.requestHash !== requestHash) {
      throw new HttpError(409, "This Idempotency-Key was already used with a different request.");
    }
    if (existing.responseStatus && existing.responseBody !== null) {
      reply.status(existing.responseStatus).send(existing.responseBody);
      return undefined;
    }
    throw new HttpError(409, "This Idempotency-Key is still being processed.");
  }

  const inserted = await db
    .insert(idempotencyKeys)
    .values({
      key,
      scope,
      requestHash,
      expiresAt: new Date(Date.now() + TTL_MS),
    })
    .onConflictDoNothing()
    .returning({ id: idempotencyKeys.id });

  if (inserted.length === 0) {
    throw new HttpError(409, "This Idempotency-Key is still being processed.");
  }

  try {
    const result = await handler();
    await db
      .update(idempotencyKeys)
      .set({ responseStatus: result.status, responseBody: result.body })
      .where(and(eq(idempotencyKeys.key, key), eq(idempotencyKeys.scope, scope)));
    return result.body;
  } catch (error) {
    await db
      .delete(idempotencyKeys)
      .where(and(eq(idempotencyKeys.key, key), eq(idempotencyKeys.scope, scope)));
    throw error;
  }
}
