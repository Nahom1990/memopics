# 0001 — Record architecture decisions

- **Status:** Accepted
- **Date:** 2026-11-29
- **Deciders:** Platform engineering

## Context

The platform spans a web storefront, an editor, background workers, an AI service and
print rendering. Decisions made early (runtime, data model, rendering pipeline,
payments) are expensive to reverse and must be understandable months later.

## Decision

We record every significant architecture decision as a numbered ADR in `docs/adr/`.

- Format: context, decision, consequences, alternatives considered.
- Status values: proposed, accepted, superseded, deprecated.
- ADRs are immutable once accepted; a later ADR supersedes an earlier one.
- Deviations from `spec.md` require an ADR and a note in `docs/progress.md`.
- Owner-dependent decisions are implemented behind configuration/abstractions and
  tracked in `docs/progress.md`, not hard-coded.

## Consequences

- Reviewers can see why a choice was made without reading every commit.
- Reversals are explicit and discoverable.
- The phase completion gate includes an ADR check when a technical choice deviates.

## Alternatives considered

- Inline comments only: rejected because they are local and easy to miss.
- A single ever-growing design document: rejected because it obscures decision history.
