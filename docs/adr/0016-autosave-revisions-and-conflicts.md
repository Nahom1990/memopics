# 0016 — Autosave, revisions and conflict handling

- **Status:** Accepted
- **Date:** 2026-12-05
- **Deciders:** Platform engineering
- **Related:** ADR 0014, ADR 0015, `spec.md` §6.6, §10 and §11, `plan.md` Phase 4 task 4.8

## Context

The document is the single source of truth. A guest or signed-in user can edit a
book in more than one tab or device, go offline, refresh, or return after the
server has advanced. Autosave must be debounced, recover local edits, detect
stale bases, and never overwrite a newer version silently. The API must
authorise every document read/write, bound the body size, and keep snapshots for
later proofing and rendering.

## Decision

- Persist the latest document in `documents` with a monotonic integer
  `revision`. Store periodic immutable snapshots in `document_versions`.
  Snapshot every 10 successful revisions; proof/order snapshots arrive in later
  phases.
- Require `If-Match: <revision>` on both full saves (`PUT`) and patch autosaves
  (`PATCH`). A missing header is `400`; a stale revision is `409` with the
  current revision and current document so the client can reload or rebase.
- Use `PUT` for the first save, local recovery after an offline/unknown state,
  and explicit "keep mine" recovery. Use `PATCH` with the Immer patch stream
  from `DocumentHistory.autosavePatches()` for normal autosaves. The server
  applies patches to its locked current row, validates the resulting document
  and then increments the revision. PATCH rejects invalid paths and document id
  changes.
- Debounce edits by 800 ms in the web workspace. A manual Save flushes
  immediately. Only one request is in flight per editor. Successful saves
  replace the local document with the returned revision/updatedAt and write a
  non-pending local snapshot.
- Keep a local snapshot under `luma:editor:<projectId>` with
  `{ document, revision, pending, savedAt }`. Legacy raw documents are treated
  as pending local edits and migrated through the document migration layer.
  Snapshots are best-effort in localStorage; failure to write does not stop the
  editor.
- When offline, keep the local snapshot pending and show "Saved on this device
  — will sync when online". On the `online` event, flush a full save so a
  possibly stale local base cannot be applied as patches. Show conflict UI when
  a `409` arrives; "Reload newer version" adopts the remote document,
  "Keep my changes" advances the base revision and resaves.
- Validate every request body with Zod, enforce document schema/invariants and
  the 5 MB serialised limit on the server and before sending. The API body limit
  is 6 MB so the document limit can return a useful validation error.
- Scope document and version queries through the same project-access checks as
  the rest of the API. Version history exposes only revision numbers and
  timestamps, not other users' documents.
- Treat photo URLs as short-lived signed derivatives. The editor refreshes the
  project query every four minutes and on focus; originals are never loaded by
  the editor.

## Consequences

- Patch autosaves keep payloads small while full saves remain a simple recovery
  path. The server is authoritative for revisions and timestamps.
- A conflict never loses the local document: it stays in memory and storage
  until the user chooses. Keeping local changes intentionally discards the
  remote version for that revision, so the dialog explains the trade-off.
- Snapshots cost one extra row every ten saves. A production retention policy
  can prune old snapshots without changing the editor contract.
- localStorage is per browser and is not a multi-device sync mechanism. It is a
  crash/offline recovery layer; the server revision remains the source of truth.
- PATCH bodies are still bounded by the global body limit. Extremely large
  patch streams or documents fail validation rather than degrading the API.
