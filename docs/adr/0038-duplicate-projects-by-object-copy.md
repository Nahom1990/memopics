# 0038 — Duplicate ordered projects by copying objects

- **Status:** Accepted (Phase 8B gap 0.1)
- **Context:** Stage B initially cloned project rows while pointing at the original
  photo objects. Deleting the source project or running retention could then break
  copies.

## Decision

Duplication writes new project/document rows only after every original and
derivative object has been copied to deterministic target keys owned by the new
project. `@photobook/project-duplication` performs the copy with retries and
progress; BullMQ runs it in the worker (`luma-project-duplication`), with an
inline fallback when Valkey is unavailable (empty projects need no storage).
Quota/storage checks happen before the target is shown as duplicating. A failed
attempt cleans target objects and can be retried; a process killed mid-copy resumes
by reusing deterministic target keys. Rows are committed only at completion.

Existing projects sharing keys are repaired with
`pnpm duplicates:repair` (`scripts/repair-duplicate-projects.mts`), which copies
shared originals/derivatives into the target project's namespace and remaps its
document photo ids before the source can be purged.

## Consequences

Deleting the source, cancelling an order and deleting the project, or running
photo retention cannot break a duplicate. Object storage temporarily needs space
for both copies; quota rejects over-limit requests before starting.
