# ADR 0030 — Database-backed print catalog, equipment registry and printability matrix

- Status: accepted
- Date: 2026-12-18
- Context: Phase 5C Stage A

## Decision

Product sizes, bindings, cover types, allowed combinations, page limits, spine
rules and print equipment are catalog data, not code branches. The seed values
in `packages/projects/src/seed-catalog.ts` exist only to create the database
rows and to supply deterministic package tests. At runtime the database tables
`print_sizes`, `print_equipment` and `print_combinations` are authoritative.

- `print_sizes` stores trim dimensions, orientation, aspect class, display and
  marketing labels, bindings, page limits, spine widths, cover turn-in, board
  overhang, bleed/safe/gutter values and price factor.
- `print_equipment` stores each printer/process capability: process kind,
  maximum sheet or roll dimensions, borderless ability, minimum size, maximum
  roll length, service status and cost factor. An empty limit means “not
  checked”, never “unlimited” or “unsupported”.
- `print_combinations` stores the enabled state of each size × binding × cover
  combination. New rows/combinations are enabled only when the current equipment
  can print them; a combination that becomes newly printable is enabled
  explicitly by an admin and never auto-enabled.
- `packages/db/src/print-catalog.ts` seeds and reads these rows;
  `configureProductRules` installs the resolved catalog into the pure
  `packages/document` printability engine.

## Printability and snapshots

`computePrintabilityMatrix(rules)` is a pure, printer/model-independent matrix:
interior and cover units are fitted independently against equipment (including
rotation where permitted and required borderless/margins), finishing processes
are checked, and a recommended in-service printer is chosen deterministically.
Reason strings are stable and plain-language.

Every project stores a `size_snapshot`, `production_snapshot` and product
geometry at creation. Existing documents keep their snapshot dimensions,
turn-in, overhang, spine width, price factor and binding page limits when an
admin edits or disables catalog entries later; catalog edits never reflow or
invalidate an existing book. New projects must choose an offerable enabled
combination and receive snapshots of the live catalog rules.

Admin routes validate same-origin/privileged sessions, write audit records and
return sanitized public availability without exposing equipment details to
storefront customers. The `/start` configurator uses accessible radio cards,
filters sizes by visual orientation, and gives plain-language reasons for
unavailable combinations.

## Alternatives considered

- **Keep size/printer limits as TypeScript unions and constants.** Rejected:
  adding a printer or size would require a deploy and would leak hard-coded
  assumptions into editor, storefront and pre-flight.
- **Auto-enable newly printable combinations.** Rejected: printing a new
  format requires physical setup, pricing and operator intent; an explicit
  admin switch makes that approval visible in the audit log.
- **Recompute existing books from the live catalog.** Rejected: a book quoted
  and designed at one size/spine cannot silently change geometry when a catalog
  row changes.

## Consequences

- UI lists and editor/pre-flight checks read runtime rules; tests and the pure
  printability engine use seed data.
- Public schema exports include snapshot fields, and a migration backfills
  existing projects and documents.
- Equipment records exist for the studio Epson L18050, planned outsourced
  partner capability and planned finishing rows with empty limits until
  confirmed — “not checked” is explicit in admin.
