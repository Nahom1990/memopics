# ADR 0026 — Deterministic rule-based auto-fill

- Status: accepted
- Date: 2026-12-12
- Context: Phase 5B.6

## Decision

Implement auto-fill as a pure, deterministic function in
`packages/document/src/autofill.ts`. It orders photos by EXIF capture time then
upload time, fills slots by role/priority, prefers orientation match with aspect
fallback, uses quality ranking for hero slots and repeats/removes spreads within
template limits. Dynamic text supports `{{title}}`, `{{year}}`, `{{date}}`,
`{{date_range}}` and `{{place}}`.

The project stores an `auto_fill` boolean. `false` means manual placement;
dynamic text still fills. Re-fill is available at any time and is one undoable
history step.

## Why

- Smart Creation (Phase 6) is not available yet; customers still need a complete
  first draft after upload.
- Determinism makes support, tests and regeneration predictable.
- Doing the work locally avoids latency, cost and privacy exposure.
- Project-level choice matches the existing Manual vs Smart choice screen and
  does not change pricing/product rules.

## Consequences

- No AI/network dependency; the engine is unit-tested against 12–100 photo sets.
- Unused photos stay in the tray and can be placed manually.
- Re-fill never silently overrides customer choices except when explicitly run.
- Low-resolution and duplicate/empty-slot warnings are surfaced to the customer.
- Phase 6 can replace or augment the engine behind the same result contract.
