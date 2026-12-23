# ADR 0024 — Template metadata, statuses and licensed assets

- Status: accepted
- Date: 2026-12-12
- Context: Phase 5B.3

## Decision

Extend the catalog template row with explicit storefront metadata rather than
putting it in opaque JSON: `featured`, `tags`, `gallery`, `available_sizes`,
`available_bindings`, `min_pages`, `max_pages`, `translation_key` and
`asset_ids`. Keep `metadata` for non-indexed details such as review status and
starter kind.

Statuses are `draft | published | unpublished | archived`. `unpublished` is
explicit so taking a product off the storefront does not look like an archive
and does not destroy the published version. Archiving keeps versions, assets and
customer projects. Hard delete is a soft delete (`deleted_at`) and is refused
when customer projects still reference the template.

Licensed reusable material lives in `template_assets` with licence, licence URL,
attribution, public-use flag, sanitisation state and usage tracking. Asset
deletion refuses while templates reference the asset and archives it instead.

## Why

- Storefront filters, sorts, thumbnails and translation keys must be queryable.
- An explicit `unpublished` state avoids accidental customer access while
  preserving the immutable published version for rollback.
- Keeping assets in a registry gives one auditable place for licences and stops
  unlicensed sample imagery from reaching print.
- Catalog and customer data must survive schema changes and visibility changes.

## Consequences

- Migrations add fields with safe defaults and map the old enum to the new one.
  The down migration maps `unpublished` to `archived`.
- Public endpoints select published/unpublished status explicitly; drafts and
  archived records never leak.
- Admin list queries join versions and usage counts and support filters/sorts.
- Publishing validates asset licence/public-use metadata and sample DPI.
- The seed remains idempotent; it preserves the original 31 templates and adds
  three polished starters (34 total) without rewriting existing versions.
