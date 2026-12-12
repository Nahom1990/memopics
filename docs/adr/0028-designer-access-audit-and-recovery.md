# ADR 0028 — Designer project access, auditing, locks and snapshot restore

- Status: accepted
- Date: 2026-12-12
- Context: Phase 5B.7

## Decision

Designer/admin access to customer projects is staff-wide rather than per-project
assignment, matching the existing support model. Every staff open is audited as
`project.staff_view` or `document.staff_view` with actor, role, owner and request
id. Staff edits add `project_activity` rows and document version actor metadata.

The customer editor shows:

- an explicit **Designer mode** notice when a staff member is editing;
- a customer activity notice when the last staff edit is recent;
- a locked notice when a designer paused customer editing.

Staff can create a lock (customer PUT/PATCH returns `423`) and unlock. Staff can
restore any snapshot as a new revision, keeping the old revision. No snapshot is
hard-deleted by restore.

Customer-facing activity omits actor emails (data minimisation); staff responses
may include the actor email and role. Activity is limited to the latest 20
entries in project detail and is never public.

## Why

- Support and design help require staff-wide access, but not silent browsing.
- Customers must know when a designer touched their book and why editing is
  paused.
- Snapshot restore is safer than editing history in place and preserves audit
  evidence.
- Hiding staff emails from customers reduces unnecessary personal-data exposure.

## Consequences

- Document saves by staff always create a version row, even outside the usual
  every-10-revisions snapshot cadence.
- Project detail includes `staffMode`, `lastStaffEdit`, `staffLocked` and recent
  activity; non-staff viewers see no actor email.
- A lock blocks customer writes but not staff writes, allowing review.
- Restore requires designer/admin, records `designer_restore` and increments the
  revision instead of rewinding it.
- Future per-project assignment can be layered on without changing the audit
  contract.
