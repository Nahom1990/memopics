# Pricing specification (Phase 8 Stage A)

- **Status:** Implemented for Phase 8 Stage A.
- **Source of truth:** `@photobook/pricing` (`model.ts`, `quote.ts`,
  `validation.ts`, `csv.ts`, `diff.ts`, `seed.ts`), `packages/db/migrations/0012_pricing.up.sql`
  and the API routes in `apps/api/src/routes/{pricing,admin-pricing}.ts`.
- **Decision record:** [`docs/adr/0033-versioned-price-lists-and-quote-engine.md`](adr/0033-versioned-price-lists-and-quote-engine.md).

## Scope

Stage A covers the price list, quote engine, admin pricing workspace, payment
account settings, editor "from" estimates and the production launch gate for
reviewed prices. Orders, checkout, receipts, snapshots, status changes, tracking
and order emails are Stage B/C and are not implemented here.

## Money and rounding

- Every stored amount is an **integer number of santim** (`*Minor`, currency
  `ETB` by default, 1 ETB = 100 santim). No floating-point arithmetic is used in
  pricing.
- All multiplications and additions check `Number.isSafeInteger` and throw
  `amount_overflow` / `invalid_amount` instead of losing precision.
- Formatting uses `Intl.NumberFormat` with the price list's `locale` (`en-ET`)
  and `currency` (`ETB`). Customer copy is localised through message keys.
- `settings.rounding` is one of `none`, `nearest_100` (nearest 1.00 ETB) or
  `nearest_1000` (nearest 10.00 ETB):
  - `none`: `total = subtotal`
  - else: `unit = 100` or `1000`, `total = floor((subtotal + unit / 2) / unit) * unit`
  - `roundingMinor = total - subtotal` (can be positive or negative).
- `settings.depositPercent + settings.balancePercent` must equal `100`.
  - `depositMinor = floor(total * depositPercent / 100)`
  - `balanceMinor = total - depositMinor` (the balance absorbs the remainder).
  - Seeded defaults are 75% deposit and 25% balance.

## Inputs and page count

`POST /v1/quotes` accepts:

- `pageCount` — integer interior page count, minimum 4, maximum 400. The cover
  is not counted. The editor, product config, quote and future orders all share
  this single `product.pageCount`.
- `size` — a print-catalog size key (for example `a4`).
- `binding` — `layflat | hardcover | wireo`.
- `cover` — `softcover | photo-wrap | linen`.
- Optional `paperKey`, `bindingVariantKey`, `coverVariantKey`, `premiumBoard`
  (default `false`) and `extras` (default `[]`).

Before pricing, the API requires the product config to be valid and the
size × binding × cover combination to be offerable in the print catalog. Any
issue returns HTTP 422 with `{ code, issues }`.

## Mandatory formulas

Let `P = pageCount`, `S = ceil(P / 2)` (the number of sheets, also the number of
spreads for a 2-page spread), and `C = settings.currency`.

1. **Paper.** A paper has a price grid keyed by size:
   `sheetMinor` (required) and `spreadMinor` (optional, `null` when absent).
   - If the selected binding has `usesSpreadPricing = true` **and**
     `spreadMinor !== null`, the paper unit is `spreadMinor`, the line quantity
     is `S`, the line basis is `per_spread`, and
     `paperAmount = S * spreadMinor`. With no explicit `paperKey`, the engine
     selects the cheapest active paper for that size using the effective unit.
   - Otherwise the paper unit is `sheetMinor`, quantity `S`, basis `per_sheet`,
     and `paperAmount = S * sheetMinor`.
   - Precisely: `paperAmount = S * unitMinor`, where
     `unitMinor = usesSpreadPricing && spreadMinor !== null ? spreadMinor : sheetMinor`.
2. **Binding.** `bindingAmount = binding.baseFeeMinor`, quantity 1, basis
   `flat`. The selected binding must be active, match the requested binding
   type, and accept `P` (`minPages <= P <= maxPages`, `P % pageStep === 0`).
3. **Cover.** `coverAmount = cover.feeMinor`, quantity 1, basis `flat`. The
   cover must be active and match the requested cover type.
4. **Premium board.** Optional. If selected, it must be enabled in the price
   list and `premiumBoardAmount = basisQuantity(basis, P) * rateMinor`, where:
   - `per_page` → quantity `P`
   - `per_spread` → quantity `S = ceil(P / 2)`
   - `per_book` → quantity `1`
5. **Extras.** Every selected extra must be unique and active. Extras are
   emitted in `sortOrder`, then `key` order. Each extra amount is
   `basisQuantity(extra.basis, P) * extra.priceMinor` using the same basis
   quantities as premium board.
6. **Totals.**
   - `subtotalMinor = sum(line.amountMinor)`
   - `totalMinor = roundMoneyTotal(subtotalMinor, settings.rounding)`
   - `depositMinor = floor(totalMinor * settings.depositPercent / 100)`
   - `balanceMinor = totalMinor - depositMinor`
7. **Warnings.** If `settings.pricesReviewed` is false, quotes and the active
   pricing response include the `prices_unreviewed` warning. Quote totals are
   still calculated so the admin calculator can test draft/published prices.

## Worked owner example

A4 portrait, 30 interior pages (`S = ceil(30 / 2) = 15`), glossy paper at
20 ETB per sheet (`sheetMinor = 2000`) and a 40 ETB spread override
(`spreadMinor = 4000`):

| Configuration                                                 | Calculation (santim)                  | Total (santim) | Total (ETB) |
| ------------------------------------------------------------- | ------------------------------------- | -------------: | ----------: |
| Perfect-bound hardcover (fee 250 ETB), cover 450 ETB          | 15 × 2000 + 25000 + 45000             |         100000 |       1,000 |
| Lay-flat binding (fee 400 ETB), photo-wrap cover 450 ETB      | 15 × 4000 + 40000 + 45000             |         145000 |       1,450 |
| Lay-flat + premium board at 12 ETB per page                   | 15 × 4000 + 40000 + 45000 + 30 × 1200 |         181000 |       1,810 |
| Lay-flat + premium board at 12 ETB per spread                 | 15 × 4000 + 40000 + 45000 + 15 × 1200 |         163000 |       1,630 |
| Lay-flat + premium board at 12 ETB per book                   | 15 × 4000 + 40000 + 45000 + 1 × 1200  |         146200 |       1,462 |
| Lay-flat with glossy, no spread override (spreadMinor = null) | 15 × 2000 + 40000 + 45000             |         115000 |       1,150 |

Additional per-spread and override cases:

- A spread override is used only when the selected binding has
  `usesSpreadPricing = true`. For perfect-bound hardcover, the same glossy A4
  paper still charges `15 × 2000 = 30000` santim (per sheet), even though
  `spreadMinor` is configured.
- Extras use the same basis quantities: a 20 ETB per-spread extra on 30 pages
  adds `15 × 2000 = 30000` santim; a 20 ETB per-page extra adds
  `30 × 2000 = 60000` santim; a per-book extra adds 2000 santim once.
- Missing paper size, inactive paper/binding/cover/extra, duplicate extras,
  non-offerable print combinations and invalid page steps return HTTP 422 with
  a machine-readable code and field-level issues; they never return a partial
  quote.

## Price-list document and versioning

The versioned document contains:

```json
{
  "papers": [{ "key", "name", "gsm", "active", "sortOrder", "prices": { "<size>": { "sheetMinor", "spreadMinor" } } }],
  "bindings": [{ "key", "name", "projectBinding", "baseFeeMinor", "usesSpreadPricing", "minPages", "maxPages", "pageStep", "active", "isDefault", "sortOrder" }],
  "covers": [{ "key", "name", "projectCover", "feeMinor", "active", "isDefault", "sortOrder" }],
  "premiumBoard": { "enabled", "name", "rateMinor", "basis" },
  "extras": [{ "key", "name", "description", "priceMinor", "basis", "active", "sortOrder" }],
  "settings": { "currency", "locale", "depositPercent", "balancePercent", "rounding", "pricesReviewed" }
}
```

- Published versions are immutable (enforced by API guards and database
  triggers). Deletion of a published version is blocked.
- At most one mutable draft exists per price list (partial unique index).
- Saving a draft accepts semantic errors so work can continue; validation
  issues are returned. Publishing revalidates and rejects any error with HTTP 422. Publishing with no draft returns 409.
- Publishing flips the draft to `published`, sets `active_version_id`, and the
  new version becomes the source for public active pricing and quotes.
- Restoring a published version replaces the current draft (or creates one)
  with a copy of the published document. Restoring a draft returns 400.
- Diff compares any two versions and reports added/removed/changed paths.
- CSV imports/exports the paper grid only; CSV amounts are integer santim.
  Malformed CSV returns 422 with `code: "csv_invalid"` and issues.

### Validation errors vs warnings

Errors block publishing: duplicate keys, empty papers/bindings/covers, missing
active price for each binding/cover type, invalid page ranges/steps, multiple
defaults for a binding/cover type, invalid amounts, invalid settings/currency/
locale, deposit/balance not summing to 100, unsupported bases/rounding.

Warnings do not block publishing: missing size price for an active paper,
unknown size key in a paper grid, active paper with no prices, missing default
binding/cover, enabled premium board at zero price, and
`settings.pricesReviewed = false`.

## Seed, permissions and launch gate

- `seedDatabase` creates one published default price list version (placeholder
  values, `settings.pricesReviewed = false`), plus two active placeholder bank
  accounts whose names/numbers/instructions contain `EXAMPLE, replace`. Seeding
  is idempotent.
- The production launch gate (`scripts/check-launch-gate.mjs`) requires both
  `LEGAL_REVIEW_STATUS=approved` and an active default price-list version whose
  `settings.pricesReviewed` is `true`. Missing database configuration, no active
  version, or unreviewed prices block release.
- Admin pricing mutations require admin role, verified 2FA, fresh step-up and
  same-origin. Designers without a grant receive a redacted overview
  (`canViewPrices: false`, no documents/lists); granted designers have
  read-only access to prices, versions, diffs and CSV export. Admin-only lists
  (bank accounts, grants, audit) are empty for designers.
- Manual bank accounts are admin-only CRUD and are published to customers only
  while active. Placeholder accounts must be replaced before launch.
