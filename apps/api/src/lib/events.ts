import type { Database } from "@photobook/db";
import { productEvents } from "@photobook/db/schema";
import { and, eq, lt } from "drizzle-orm";

/** Delete every event for a project. Used by the user-facing deletion path. */
export async function deleteProjectEvents(db: Database, projectId: string): Promise<number> {
  const removed = await db
    .delete(productEvents)
    .where(eq(productEvents.projectId, projectId))
    .returning({ id: productEvents.id });
  return removed.length;
}

/**
 * Retention job body. First-party events are kept for EVENT_RETENTION_DAYS and
 * then pruned; the scheduled worker can call this with the configured cutoff.
 */
export async function pruneProductEvents(db: Database, olderThan: Date): Promise<number> {
  const removed = await db
    .delete(productEvents)
    .where(lt(productEvents.createdAt, olderThan))
    .returning({ id: productEvents.id });
  return removed.length;
}

/** Remove a single event, e.g. for a support request. */
export async function deleteProductEvent(
  db: Database,
  projectId: string,
  eventId: string,
): Promise<boolean> {
  const removed = await db
    .delete(productEvents)
    .where(and(eq(productEvents.id, eventId), eq(productEvents.projectId, projectId)))
    .returning({ id: productEvents.id });
  return removed.length > 0;
}
