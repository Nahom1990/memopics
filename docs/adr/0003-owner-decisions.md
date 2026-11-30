# 0003 — Owner decisions after Phase 0

- **Status:** Accepted
- **Date:** 2026-11-30
- **Deciders:** Product owner, platform engineering
- **Related:** Phase 0 open questions, ADR 0004, ADR 0005, `spec.md` §11, `plan.md` Phase 8

## Context

Phase 0 used configurable placeholders for brand, domain, currency, payments,
hosting, storage, email, legal copy, analytics, Sentry, ownership and licensing.
The owner has now answered the questions that block Phase 1. The answers are
implemented as configuration and documented here so later phases do not
re-litigate them.

## Decision

| #   | Area              | Decision                                                                                                                                                                                                                                                    |
| --- | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Brand             | Public name **Luma**. Primary slogan **“Life, in pages.”**, secondary **“Moments into memories.”** Name and slogans live in env/config and `site_settings`; components do not hard-code them.                                                               |
| 2   | Domain            | Canonical production URL **https://luma.com.et**; `http://localhost:3000` remains the local development default.                                                                                                                                            |
| 3   | Contact / socials | Contact email and social URLs are **not supplied yet**. Keep them empty and hidden; never invent them.                                                                                                                                                      |
| 4   | Currency / locale | **ETB** (Ethiopian Birr, ISO 4217), integer minor units (santim). Default locale **en-ET**; currency and locale are config and formatted with `Intl`.                                                                                                       |
| 5   | Payments          | Payments are collected **offline/manual**. Keep the `PaymentProvider` abstraction; the only adapter is `ManualPaymentProvider`. An admin records 75% deposit and 25% balance receipts with amount, method, reference and note. See ADR 0004.                |
| 6   | Hosting           | Compute hosting is **undecided** between Ethio Telecom and Cloudflare. Assume Cloudflare for DNS/CDN/R2. No hosting-specific code; all services stay containerised and 12-factor. Decide in Phase 10. See ADR 0005.                                         |
| 7   | Storage / CDN     | S3-compatible API only. **MinIO for local development**, **Cloudflare R2 for production**, selected by config. No vendor-specific code paths. MinIO must never be used in production.                                                                       |
| 8   | Email             | **Resend** for production, behind an `EmailProvider` abstraction, with a **Mailpit/SMTP** adapter for local development. SPF/DKIM/DMARC records for `luma.com.et` are documented for operations.                                                            |
| 9   | Legal             | Owner will have copy reviewed locally. Keep clearly marked **DRAFT** privacy, terms, cookies and imprint pages; `LEGAL_REVIEW_STATUS=placeholder`. Phase 10 release gate fails unless the status is `approved`. Never present drafts as final legal advice. |
| 10  | Analytics         | **None enabled.** Add only an `AnalyticsProvider` interface, disabled by default and consent-aware. Cloudflare Web Analytics is the preferred future adapter.                                                                                               |
| 11  | Sentry            | DSNs remain empty; reporting disabled.                                                                                                                                                                                                                      |
| 12  | CODEOWNERS        | Replace `@photobook-team` with `@YOUR_GITHUB_USERNAME` as a placeholder for the owner's GitHub handle.                                                                                                                                                      |
| 13  | Licence           | Proprietary, all rights reserved. Add a proprietary `LICENSE`; keep `package.json` `"license": "UNLICENSED"`; assume a private repository.                                                                                                                  |
| 14  | Redis / MinIO     | Replace Redis with **Valkey** (drop-in, permissive licence) in Compose, configuration and the licence register. MinIO remains local-only; document that it must not be used in production.                                                                  |

## Consequences

- Brand, slogans, domain, currency and locale are configuration, not literals in
  components. A local `.env` may differ from production without code changes.
- The manual payment flow needs an admin receipt UI and order state machine in
  Phase 8; no webhook/refund adapter exists yet. Those become backlog items.
- Email delivery is testable locally with Mailpit and swappable to Resend.
- Legal pages are intentionally indexed as `noindex` while they are drafts.
- The release gate is explicit: `pnpm release:check` fails until legal review is
  approved.
- Production compute can move between Ethio Telecom and Cloudflare without
  rewriting application code.
- Valkey keeps Redis protocol compatibility (BullMQ/`redis://` URLs) without the
  Redis 7 licence concern.

## Alternatives considered

- Hard-code the brand and slogans: rejected because the owner may localise or
  change campaign copy, and spec §15 requires content-driven marketing.
- Integrate a payment provider now: rejected; the owner collects payments
  offline and provider choice would add unused complexity and secrets.
- Use Redis 7 anyway: viable technically, but Valkey is drop-in and has a
  permissive licence, which removes an avoidable legal review item.
- Pick a hosting provider before Phase 10: rejected; no capacity, pricing or
  data-residency information is available yet.
