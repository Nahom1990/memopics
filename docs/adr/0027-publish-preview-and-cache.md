# ADR 0027 — Publish, preview descriptors and cache revalidation

- Status: accepted
- Date: 2026-12-12
- Context: Phase 5B.5 and 5B.6

## Decision

Publishing is a transactional operation: save the draft, validate/preflight,
lock the template, convert the draft row to `published`, archive the previous
published version, write preview descriptors, update metadata and audit the
change. Critical issues block; warnings require an explicit acknowledgement.
Admins require recent step-up for publish, rollback, price, visibility and
featured changes.

Published versions store deterministic preview descriptors (cover, gallery and
spread summaries) so storefront and admin previews do not need to execute the
editor. Customer projects copy the published version at creation and remain
independent.

Storefront pages keep `revalidate = 300` as a fallback and additionally
revalidate `/`, `/templates`, `/templates/[slug]` and admin paths after publish,
unpublish, archive, restore and rollback. The public catalog returns only the
published document and preview metadata.

## Why

- Storefront previews must not expose drafts or wait on a renderer.
- Immutable versions plus project copies prevent silent changes to customer
  books.
- Publish-time revalidation makes new work visible promptly without dropping
  ISR/CDN caching.
- Step-up and audit match the Phase 5B permission matrix.

## Consequences

- Render workers can later replace descriptors with generated image assets
  without changing the public contract.
- Publishing without a save still saves once in the transaction to avoid a
  stale draft.
- Unpublish/archive/restore reuse the same revalidation path.
- Existing projects never migrate to newer versions automatically.
