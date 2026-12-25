#!/usr/bin/env node
/**
 * Production launch gate. Run only for a production release, never in normal CI.
 * Legal drafts must never be presented as final legal advice, and placeholder
 * prices must be reviewed by the owner before the storefront can take orders.
 */
import pg from "pg";

function block(message) {
  console.error(`[launch-gate] Blocked: ${message}`);
  process.exit(1);
}

const status = (process.env.LEGAL_REVIEW_STATUS ?? "placeholder").trim();

if (status !== "approved") {
  console.error(
    `[launch-gate] Blocked: LEGAL_REVIEW_STATUS is "${status || "(empty)"}", expected "approved".`,
  );
  console.error("[launch-gate] Have privacy, terms, cookies and imprint reviewed before release.");
  process.exit(1);
}

const databaseUrl = (process.env.DATABASE_URL ?? "").trim();
if (!databaseUrl) {
  block("DATABASE_URL is required to verify that the active price list has been reviewed.");
}

const client = new pg.Client({ connectionString: databaseUrl });
try {
  await client.connect();
  const result = await client.query(
    `SELECT v.version, v.document->'settings'->>'pricesReviewed' AS prices_reviewed
       FROM price_lists l
       JOIN price_list_versions v ON v.id = l.active_version_id
      WHERE l.key = 'default'
      LIMIT 1`,
  );
  const row = result.rows[0];
  if (!row) {
    block("No active default price list version was found.");
  }
  if (row.prices_reviewed !== "true") {
    block(
      `Active price list v${row.version} has pricesReviewed="${row.prices_reviewed ?? "(missing)"}", expected "true".`,
    );
  }
  console.log(
    `[launch-gate] Legal review is approved and price list v${row.version} is marked reviewed.`,
  );
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  block(`Could not verify the active price list (${message}).`);
} finally {
  await client.end().catch(() => {});
}
