# ADR 0023 — Template versions, authoring and publishing

- Status: accepted
- Date: 2026-12-11
- Context: Phase 5B-2 template mode

## Decision

Templates are catalog records. Their layout is an immutable **template version**
row. A template can hold at most one `draft` and one `published` version at a
time; archived versions remain as history. Publishing moves the draft row to
`published` and archives the previous published row. The first save after a
publish creates the next draft as version `n + 1`.

A project stores `template_version_id` at creation and copies the version
document into the project with `fillTemplateDocument`. Existing projects are
never rewritten when a newer version is published.

## Why

- The storefront needs a stable published document for flip-through previews
  even while designers continue editing.
- Customer books must keep the version they started from, so later template
  changes cannot silently move pages, slots or prices under them.
- Rollback needs an auditable immutable source. Copying a version into a new
  published row keeps project references and history intact.
- Reusing the existing document model avoids a second layout format and keeps
  preflight, commands, rendering and print output shared with the editor.

## Consequences

- Publishing is a transactional operation with row locks on the template and
  its draft. Critical preflight issues block publishing; warnings require an
  explicit acknowledgement. Informational notes do not.
- Publishing, rollback, visibility and price changes require an admin and a
  recent step-up verification. Designers can create/edit drafts and submit them
  for review, and can manage licensed assets.
- The public catalog exposes `publishedVersion` and `preview.document` only.
  Drafts are never public.
- The migration adds `template_versions`, `template_assets`, a nullable
  `projects.template_version_id` and supporting enums/indexes. Its down
  migration restores the previous schema without deleting catalog or customer
  records.
- The seed creates one published starter version for each non-custom catalog
  template and three default themes. Custom blank templates remain blank so
  customers still start from the normal starter document.
- A customer-created project starts from the published version and is then
  independent of it. The editor auto-fills empty template photo slots from
  ready project photos on first open, in a deterministic upload order.
