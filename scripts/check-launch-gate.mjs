#!/usr/bin/env node
/**
 * Production launch gate. Run only for a production release, never in normal CI.
 * Legal drafts must never be presented as final legal advice.
 */
const status = (process.env.LEGAL_REVIEW_STATUS ?? "placeholder").trim();

if (status !== "approved") {
  console.error(
    `[launch-gate] Blocked: LEGAL_REVIEW_STATUS is "${status || "(empty)"}", expected "approved".`,
  );
  console.error("[launch-gate] Have privacy, terms, cookies and imprint reviewed before release.");
  process.exit(1);
}

console.log("[launch-gate] Legal review status is approved.");
