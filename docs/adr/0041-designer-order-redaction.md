# 0041 — Designer order view and field redaction

- **Status:** Accepted (Phase 8C)
- **Decision:** Admin order endpoints authenticate both `admin` and `designer`
  staff, but role handling is explicit at every response boundary. Designers
  receive only order number, project title, size, binding, cover, status,
  production stage, revision and production-copy data. Customer name, phone,
  email, delivery details, notes, prices/totals, payments, bank references,
  consent and audit are omitted from list/detail JSON, not hidden in CSS.
  Designers may move paid orders to in-progress/ready and back with a reason,
  edit production copies and view the production ticket. Payments, notes,
  cancellation, completion, reopening, erasure, CSV export and dashboard are
  admin-only with fresh TOTP step-up where required.
