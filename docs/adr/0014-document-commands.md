# 0014 — Immutable document commands and patch history

- **Status:** Accepted
- **Date:** 2026-12-04
- **Deciders:** Platform engineering
- **Related:** ADR 0013, ADR 0015, ADR 0016, `spec.md` §10, `plan.md` Phase 4 tasks 4.2–4.3

## Context

The editor must treat the document as the single source of truth. Every edit
needs undo/redo of at least 100 steps, a visible history list, autosave deltas,
and later a conflict strategy against the server. Editing the React state
directly would make undo, validation and persistence impossible to reason about.

## Decision

- Define one discriminated `DocumentCommand` union for every mutation: add,
  move, transform, rotate, lock, reorder, delete, duplicate, paste, edit text,
  edit photo crop/adjustments, change spread background, add/duplicate/remove
  spreads, change product settings and cover spine.
- Apply each command through Immer's `produceWithPatches`. The result is a new
  immutable document plus forward and inverse patches. The store never mutates
  the current document in place.
- Validate the result with the Zod document schema and the print invariants
  after every command. Invalid commands throw and leave history untouched.
- Store a bounded `DocumentHistory` (default 200 steps, hard minimum 100) with
  entry id, label, timestamp, forward patches and inverse patches. Undo applies
  inverse patches; redo applies forward patches; `jumpTo` repeatedly undoes or
  redoes so the visible history can scrub.
- Compute autosave deltas as the patch set between the last saved document and
  the current document, not by sending the whole document. Stage 4A persists
  those deltas locally; Stage 4B sends them through the authenticated API.
- Use the same command path for palette actions, canvas drag/transform, keyboard
  nudges, clipboard paste and spread operations. There is no second editing
  path.
- Sanitise text at the command boundary and enforce the 5 MB serialised document
  limit before saving.
- Keep command labels, IDs and millimetre geometry independent of Konva so the
  patch stream can be replayed against a renderer, a server or a test.

## Consequences

- Undo/redo is deterministic and cheap, and the history list is derived from
  the same entries that perform the undo.
- Patches expose internal paths such as `spreads.0.elements.1.x`. They are an
  internal persistence format for now; any remote replay must carry the
  document revision and reject stale bases.
- A remote conflict cannot be resolved by blindly applying patches. Stage 4B uses the revision and the explicit conflict policy in ADR 0016; regular
  autosaves send the patch stream to the server.
- Documents stay small because deltas are small. The 5 MB guard is still
  necessary for pathological documents with thousands of elements.
- Commands are testable without a browser. The Phase 4A tests cover arbitrary
  move/rotate round-trips, 120-step undo/redo, history scrubbing, autosave
  deltas, validation failures and migration fixtures.
