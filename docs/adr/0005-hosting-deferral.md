# 0005 — Defer production compute hosting to Phase 10

- **Status:** Accepted
- **Date:** 2026-11-30
- **Deciders:** Product owner, platform engineering
- **Related:** ADR 0003, `spec.md` §11, `plan.md` Phase 10

## Context

The owner is deciding between Ethio Telecom and Cloudflare for production
compute. The choice affects networking, managed services, data residency and
cost, but no final decision exists. Phase 1–9 should not block on it.

## Decision

- Write no hosting-specific application code.
- Keep every service containerised and 12-factor: configuration from env,
  stateless web/API/worker processes, S3-compatible storage, PostgreSQL and
  Valkey via URLs.
- Assume Cloudflare for DNS, CDN and R2 object storage in production.
- Record the final compute host and deployment topology in a Phase 10 ADR and
  Terraform/IaC module. The Phase 10 launch checklist includes the decision.
- `HOSTING_PROVIDER=undecided` is a documented config value, not a feature flag.

## Consequences

- The same images can run on Ethio Telecom infrastructure, Cloudflare
  containers, or any container host with PostgreSQL, Valkey and S3.
- No CDN or hosting SDK is imported into application code.
- Phase 10 must validate network egress, TLS, backups, DNS and data residency
  for the chosen host.

## Alternatives considered

- Choose Cloudflare now: likely, but the owner has not confirmed commercial and
  regulatory terms.
- Choose Ethio Telecom now: no confirmed managed Postgres/object-storage
  offering or capacity plan.
- Build separate hosting adapters: rejected as premature abstraction with no
  concrete second implementation.
