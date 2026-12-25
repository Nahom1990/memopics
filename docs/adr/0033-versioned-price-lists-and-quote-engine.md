# ADR 0033 — Versioned price lists and pure quote engine

- Status: accepted
- Date: 2026-12-23
- Context: Phase 8 Stage A (pricing, manual payment settings, editor price
  estimate and launch gate)

## Context

The editor needs a real "from" price before checkout exists. The owner needs to
review and change ETB prices without code edits or floating-point rounding
drift, while designers need to design without seeing commercial prices unless
explicitly granted read-only access. Phase 8 Stage B will need immutable order
snapshots, so price history must be versioned and published versions must never
change. The existing print catalog already owns size/binding/cover offerability
and must remain the single source of printability.

## Decision

1. **One versioned `PriceList` document.** A price list holds papers (paper ×
   size sheet prices plus optional spread override), bindings, covers, premium
   board, extras and settings (currency, locale, deposit/balance percentages,
   rounding, `pricesReviewed`). The document is validated with strict Zod
   schemas in `@photobook/pricing`.
2. **Immutable published versions + one mutable draft.** `price_lists` points
   at the active published version; `price_list_versions` stores immutable
   `published` documents and at most one `draft` (partial unique index). DB
   triggers reject updating/deleting published versions and publishing with a
   modified document. Publishing activates the version; restoring copies a
   published version into the draft; diffs compare any two versions.
3. **Pure pricing engine in `@photobook/pricing`.** `quote`, `listOptions`,
   validation, diff, CSV, money and manual-payment helpers are pure TypeScript
   with no DB or HTTP imports and must stay at 100% coverage. All amounts are
   integer santim; page count is the single interior `product.pageCount` and
   sheets/spreads derive from `ceil(pageCount / 2)`. Paper uses the spread
   override only when the selected binding sets `usesSpreadPricing`; otherwise
   it charges the sheet price. Premium board and extras support
   `per_book | per_page | per_spread`. Global rounding is optional and deposit/
   balance split uses floor/remainder so parts always sum to the total.
4. **DB and API boundary enforce offerability and access.** Public
   `GET /v1/pricing/active` and `POST /v1/quotes` read only the active version
   and reject combinations that `validateProductConfig` or the print catalog
   rejects (422 with codes). Admin pricing routes save drafts (allowing semantic
   errors so work can continue), block publishing on errors, return validation
   warnings for review, expose CSV export/import, version diff/restore, manual
   bank-account CRUD and admin-only designer read grants. Admin mutations use
   the standard admin guard (role + 2FA + fresh step-up + same origin) and
   write audit rows. Designers without a grant receive a redacted overview;
   granted designers are strictly read-only and never see admin-only lists.
5. **Seed and launch gate.** Seeding creates a published placeholder version
   with `pricesReviewed = false` and two `EXAMPLE, replace` bank accounts.
   `scripts/check-launch-gate.mjs` fails unless legal review is approved and
   the active default price list has `pricesReviewed = true`.
6. **Editor estimate.** The top bar and size-change dialog call
   `POST /v1/quotes` for a real "from" estimate (cheapest/default paper when no
   paper is selected), format with Intl in ETB, and keep the Order button
   disabled until Stage B. The customer copy is localised through message keys.

## Consequences

- Positive: deterministic integer pricing shared by web, API and future
  checkout; immutable price history for Stage B snapshots; safe parallel
  editing through a single draft; owner review and launch-gate enforcement;
  read-only designer visibility with an auditable grant.
- Costs: a published version must be republished to change active prices; a
  draft can hold invalid intermediate states and is blocked at publish; bank
  accounts remain manual (no provider webhooks/refunds); paper CSV covers only
  the paper grid and advanced rules stay in the JSON document.
- Guardrails: pricing math changes require updating `docs/pricing-spec.md` and
  package property/table tests; all customer-facing amounts remain integer
  santim until Intl formatting; Stage B must snapshot the full quote/total, not
  re-quote historic orders against future active price lists.

## Evidence

- `docs/pricing-spec.md` — mandatory formulas, validation and worked example.
- `packages/pricing` — 100% covered engine, CSV, diff, validation, seed tests.
- `apps/api/src/pricing.test.ts` — public/admin API, worked example, versioning,
  CSV, grants, bank accounts and security tests.
- `tests/e2e-phase8/` — admin grid edit/publish, calculator, CSV round-trip,
  bank CRUD, designer redaction/grant and axe checks.
