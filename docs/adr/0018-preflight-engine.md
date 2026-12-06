# 0018 — Shared pure pre-flight engine and order gate

- **Status:** Accepted
- **Date:** 2026-12-06
- **Deciders:** Platform engineering
- **Related:** ADR 0014, `spec.md` §6.6, §9.4, `plan.md` Phase 5 task 5.3

## Context

The editor must warn about print-safety problems before an order is placed and
the API must expose the same result. Running two implementations would allow
the client to say "ready" while the server blocks the order. Issues also need
to be clickable in the editor, grouped by severity and re-checked after edits.

## Decision

- Put the engine in `packages/document/src/preflight.ts` as a pure function over
  a migrated Document plus optional asset metadata. It has no DOM, network or
  database dependency.
- Use a table-driven rule set with stable issue codes, severities
  (`critical`, `warning`, `info`), remedies and optional `spreadId`,
  `pageIndex`, `elementId` and `fixable` targets. Rules cover low DPI, missing
  photos, empty frames, bleed/safe-area problems, text overflow, spine/cover
  issues and export-blocking conditions.
- Expose `orderGate(result, acknowledgedWarnings)` as the single decision point.
  Critical issues always block. Warnings require an explicit acknowledgement
  before the order action may proceed. The Phase 8 button remains disabled, but
  the gate is unit-tested now so wiring cannot drift later.
- Share the package function with `POST /v1/projects/:id/preflight`. The route
  authorises like every project route and accepts an optional unsaved
  `{document}` for live checks; otherwise it checks the saved, migrated
  document. The 5 MB body limit and Zod/invariant validation apply to the
  optional document.
- The panel waits 550 ms after document changes before rerunning, groups issues
  by severity, jumps to the affected spread/page/element and emits
  `preflight_shown` and `preflight_fixed` product events. Fixable issues show
  their remedy rather than pretending there is an automatic fix.

## Consequences

- Client and server cannot disagree about whether an order is possible.
- Rules are testable in a table without spinning up a browser or database.
- The Phase 8 order flow must call the same gate and still enforce it on the
  server; a disabled button is not a security control.
- Some remedies are textual because automatically changing a user's layout
  would be surprising. DPI and aspect fixes remain explicit user choices.
