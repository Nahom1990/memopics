# 0004 — Manual payments for Phase 8

- **Status:** Accepted
- **Date:** 2026-11-30
- **Deciders:** Product owner, platform engineering
- **Related:** ADR 0003, `spec.md` §9.5/§11.1/§13, `plan.md` Phase 8

## Context

The owner collects payment manually, offline, and does not want a payment
provider integration yet. The original plan assumed a provider adapter with
webhooks and refunds. We still need an auditable 75% deposit / 25% balance
flow and a clean boundary for a future provider.

## Decision

- Keep the `PaymentProvider` abstraction from `spec.md` §11.1.
- The only adapter is `ManualPaymentProvider` (`packages/pricing/src/payments.ts`).
  It exposes manual-only capabilities and rejects intent creation, webhooks and
  provider refunds with `ManualPaymentError` (`unsupported_operation`).
- An authorised admin records a receipt with:
  - kind: `deposit` or `balance`;
  - amount in integer minor units;
  - method: cash, bank transfer, mobile money or other;
  - reference (required);
  - note (optional);
  - received-at timestamp and recording admin user id.
- The deposit is 75% and the balance is 25% of the order total, computed with
  integer arithmetic. The balance absorbs any rounding remainder.
- Receipts advance the order payment state:
  `awaiting_deposit → deposit_paid`, and
  `awaiting_balance → balance_paid`.
- Phase 8 implements the admin receipt API/UI, immutable receipt records,
  audit-log entries and the full order state machine. Phase 1 only adds the
  shared domain and schema groundwork.
- Provider webhooks and refunds are moved to `docs/backlog.md`.

## Consequences

- No payment-provider secrets are needed in `.env.example`.
- Every payment is traceable to an admin, a reference and a timestamp.
- There is no automatic reconciliation; the admin UI must show expected versus
  recorded amounts and reject mismatches.
- A future card/mobile-money provider can implement the same interface without
  changing order code. Webhook verification and refunds will need a new ADR or
  an update to this one.

## Alternatives considered

- Keep a mock provider with fake card intents: rejected as misleading; manual
  receipts are simpler and match the real business process.
- Integrate Telebirr/Stripe now: rejected by the owner for Phase 8.
- Store only a paid/unpaid boolean: rejected because the business requires a
  deposit, a balance and an audit trail.
