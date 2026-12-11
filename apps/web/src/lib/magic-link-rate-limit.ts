import "server-only";

import { consumeRateLimit } from "@photobook/auth";
import { getDatabase } from "@photobook/db";
import { createHash } from "node:crypto";

const MAX_REQUESTS = 5;
const WINDOW_SECONDS = 15 * 60;
const LOCK_SECONDS = 15 * 60;

/**
 * Limit magic-link emails per address without storing the address in the
 * lockout table. Auth.js itself has no built-in send throttle.
 */
export async function consumeMagicLinkQuota(email: string) {
  const identifier = `magic-link:${createHash("sha256")
    .update(email.trim().toLowerCase())
    .digest("hex")}`;

  return consumeRateLimit(getDatabase().db, identifier, {
    max: MAX_REQUESTS,
    windowSeconds: WINDOW_SECONDS,
    lockSeconds: LOCK_SECONDS,
  });
}
