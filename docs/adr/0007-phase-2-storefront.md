# 0007 — Phase 2 public storefront

- **Status:** Accepted
- **Date:** 2026-12-02
- **Deciders:** Platform engineering
- **Related:** ADR 0003, ADR 0006, `spec.md` §4–§5, `plan.md` Phase 2

## Context

Phase 2 adds the public Luma storefront on top of the Phase 1 catalog API. The
site must be warm and editorial, fully API-driven, indexable, usable without
JavaScript for its initial content, instant when filtering, accessible, and
within strict Lighthouse budgets. Copy must be i18n-ready while English is the
only locale for now. Legal pages are visible but must never look approved.

## Decisions

### Copy and locale

- Use `next-intl` 4.x with a fixed English locale and no locale-prefixed
  routes.
- Resolve messages on the server and pass a serializable copy tree to
  `ClientCopyProvider`. Client components use `useCopy`; the next-intl runtime
  is not shipped to the browser.
- Keep all user-facing strings in `apps/web/messages/en.json`, including error,
  legal, catalog and consent copy. API content remains in the database.

### API boundary

- Server components use `serverApi`, backed by `API_INTERNAL_URL` when set and
  `NEXT_PUBLIC_API_URL` otherwise.
- Browser code imports only `env.public.ts` and the generated typed client. It
  never imports server env validation.
- Catalog and content responses are validated with shared Zod schemas at the
  server boundary. Browser-side catalog parsing uses lightweight types and
  parsers in `catalog-types.ts` to avoid shipping Zod.
- Site settings come from the API with environment fallbacks. Empty contact and
  social values are filtered out, so the footer is correct with none or all
  socials configured.

### Routing and data freshness

- Home reads `searchParams`, so it remains dynamically server-rendered for the
  initial filter state. Client filter changes use the typed client and
  `history.replaceState`, keeping the URL shareable without a full navigation.
- Template detail pages use `generateStaticParams` and ISR (`revalidate = 300`).
- The catalog is fetched twice on Home: once with the active filter and once
  with `series=custom`. Custom templates are appended to the filtered result so
  the Custom card is always visible, including on empty filters.
- API failures render a friendly retry state rather than an empty catalog.

### Assets and rendering

- Store original catalog art as SVG and generate WebP derivatives with `sharp`.
  The API stores WebP URLs; Next image optimization serves responsive
  AVIF/WebP via `/_next/image`.
- Use a small native `ResponsiveImage` with an explicit `srcSet` on Home and
  cards. This keeps the Next Image client runtime out of the initial bundle.
- Self-host Fraunces, Manrope, Noto Sans Ethiopic and Noto Serif Ethiopic as
  variable TTFs through `next/font/local`, with `font-display: swap` and
  metric-adjusted fallbacks. Amharic/Ge’ez text is covered by the Ethiopic
  families.

### Component and bundle choices

- Replace the local Radix Slot wrapper with a dedicated `ButtonLink` and remove
  `Button asChild`. This fixed a hydration mismatch and removed slot code from
  the initial bundle.
- Use native `<details>/<summary>` for FAQ items instead of a Radix accordion.
- Use a custom accessible mobile menu instead of the Radix Sheet.
- Split `cn` (clsx-only) from `cnMerge` (tailwind-merge) so overlay primitives
  load tailwind-merge only when needed.
- Lazy-load the cookie-consent banner after idle and the template quick view
  only when opened.
- Remove the root `loading.tsx`; its Suspense boundary delayed LCP.

### Security and legal

- Add a Next-compatible CSP, production-only HSTS, frame/referrer/permissions
  policies and no inline secrets.
- Keep all four legal pages visible as drafts with a persistent “Draft, not yet
  legally reviewed” banner. Exclude draft legal pages from the sitemap.
- Do not present draft copy as legal advice or as final terms.

### Performance verification

- Enforce Lighthouse budgets in `lighthouserc.cjs`: Performance ≥ 90,
  Accessibility ≥ 95, SEO ≥ 95, LCP < 2.5 s, CLS < 0.1 and initial script
  transfer < 170 KiB.
- Use `throttlingMethod: "devtools"`. Lantern’s simulated LCP (~4 s) did not
  match observed LCP (~0.5–1.8 s) or Playwright measurements (1.86 s Home,
  1.0 s detail).

## Consequences

- The initial Home and card path does not ship the Next Image or next-intl
  client runtimes.
- Home remains dynamic; only detail and content pages are statically generated
  or ISR.
- Tests must exercise filters, keyboard navigation, legal drafts, sitemap,
  Amharic font loading and visual snapshots in Playwright. Unit coverage alone
  is not the storefront gate.
- Lighthouse results are sensitive to the Chrome/runner environment; visual
  baselines are Linux Chrome-specific.
- Adding a locale later requires routing, message negotiation and font subset
  work; the copy is ready but the URL strategy is deliberately fixed.
- Legal pages still require owner/legal review before release.

## Alternatives considered

- **Locale-prefixed routes now.** Rejected because only English is required and
  it would add routing and canonical complexity without a current user benefit.
- **Client-side next-intl runtime.** Rejected to keep the initial bundle within
  budget.
- **Client-only filtering.** Rejected because filtered results must be
  server-rendered and shareable for SEO.
- **One catalog request plus client-side Custom merge.** Rejected because the
  Custom series must remain visible even when the filtered request returns
  nothing.
- **Next `<Image>` everywhere.** Kept available for image optimization, but the
  native responsive wrapper avoids shipping the client runtime on the critical
  Home/card path.
- **Lantern Lighthouse throttling.** Rejected after it produced simulated LCP
  values far above observed and Playwright measurements.
