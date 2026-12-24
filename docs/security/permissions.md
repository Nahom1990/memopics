# Permission matrix

- **Status:** Active for Phase 5B (admin identity and template mode).
- **Source of truth:** `@photobook/auth` role ranks, API route guards and the
  `/admin` server layout.
- **Rule:** authentication only proves who you are. Every mutation also checks
  role, resource ownership, and (for staff) a recent TOTP step-up.

## Roles

| Role       | Meaning                                                                                                                                                                                                                                |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `guest`    | Anonymous browser with an optional guest session. Can create a draft and upload photos for that guest session only.                                                                                                                    |
| `customer` | Signed-in book owner. Can manage their own projects and choose a published template.                                                                                                                                                   |
| `designer` | Staff. Can see the admin dashboard, draft/submit templates, manage licensed assets, rename/reorder catalog groups, and open customer projects. Cannot manage users, publish/roll back, change price/visibility, or read the audit log. |
| `admin`    | Full staff role. Can invite/change/disable users, reset 2FA, publish/roll back/archive templates, change price/visibility, hide catalog groups, and read the audit log.                                                                |

`admin` includes every `designer` capability. `designer` includes every
`customer` capability. Ownership checks still apply to customer projects.

## Capability matrix

| Capability                                          | Guest                             | Customer                     | Designer                                                                        | Admin                    | Enforcement                                                                                                 |
| --------------------------------------------------- | --------------------------------- | ---------------------------- | ------------------------------------------------------------------------------- | ------------------------ | ----------------------------------------------------------------------------------------------------------- |
| Browse public catalog / template detail             | ✅                                | ✅                           | ✅                                                                              | ✅                       | Public API, no session                                                                                      |
| Create/own a guest project                          | ✅                                | —                            | —                                                                               | —                        | Guest session + project owner check                                                                         |
| Create/own a signed-in project                      | —                                 | ✅                           | ✅                                                                              | ✅                       | Session user id + owner check                                                                               |
| Edit own project/document                           | —                                 | ✅                           | ✅                                                                              | ✅                       | `requireProjectAccess`                                                                                      |
| Start from a published template                     | ✅                                | ✅                           | ✅                                                                              | ✅                       | Template status = `published`                                                                               |
| Admin dashboard                                     | —                                 | —                            | ✅ read                                                                         | ✅ read                  | `requireStaffShell`                                                                                         |
| Staff sign-in                                       | —                                 | —                            | magic link + TOTP                                                               | magic link + TOTP        | `requireApiRole(…, "designer")`                                                                             |
| Create/edit template draft                          | —                                 | —                            | ✅                                                                              | ✅                       | Staff route; document Zod + version row lock                                                                |
| Submit template for review                          | —                                 | —                            | ✅                                                                              | ✅                       | Staff route + audit                                                                                         |
| Publish / change visibility                         | —                                 | —                            | —                                                                               | ✅                       | Admin mutation + fresh step-up                                                                              |
| Archive template                                    | —                                 | —                            | —                                                                               | ✅                       | Admin mutation + fresh step-up                                                                              |
| Roll back template version                          | —                                 | —                            | —                                                                               | ✅                       | Admin mutation + fresh step-up + audit                                                                      |
| Edit catalog groups/series                          | —                                 | —                            | ✅ rename/reorder                                                               | ✅                       | Staff route; admin-only hide/visibility                                                                     |
| Asset library register/edit                         | —                                 | —                            | ✅                                                                              | ✅                       | Staff route + licence validation + audit                                                                    |
| View/open customer project                          | —                                 | own only                     | ✅ staff access                                                                 | ✅                       | `requireProjectAccess` + staff access audit                                                                 |
| List users                                          | —                                 | —                            | —                                                                               | ✅                       | `GET /v1/admin/users`                                                                                       |
| Invite designer/admin                               | —                                 | —                            | —                                                                               | ✅                       | `POST /v1/admin/invitations` + step-up                                                                      |
| Accept own invitation                               | —                                 | ✅                           | ✅                                                                              | ✅                       | Signed-in email must match invitation                                                                       |
| Change role                                         | —                                 | —                            | —                                                                               | ✅                       | `PATCH /v1/admin/users/:id` + step-up                                                                       |
| Disable/enable account                              | —                                 | —                            | —                                                                               | ✅                       | `PATCH /v1/admin/users/:id` + step-up                                                                       |
| Reset another user's 2FA                            | —                                 | —                            | —                                                                               | ✅                       | `POST /v1/admin/users/:id/reset-2fa` + step-up                                                              |
| View audit log                                      | —                                 | —                            | —                                                                               | ✅                       | `GET /v1/admin/audit`                                                                                       |
| Read pricing workspace                              | —                                 | —                            | redacted by default; read-only with grant                                       | ✅                       | `GET /v1/admin/pricing` + pricing grant                                                                     |
| Edit/publish/restore price list                     | —                                 | —                            | —                                                                               | ✅                       | Admin mutation + step-up + validation                                                                       |
| Import/export paper CSV                             | —                                 | —                            | export only with grant                                                          | ✅                       | Read guard for export; admin mutation for import                                                            |
| Manage manual bank accounts                         | —                                 | —                            | —                                                                               | ✅                       | Admin routes + step-up + audit                                                                              |
| Grant/revoke designer price access                  | —                                 | —                            | —                                                                               | ✅                       | Admin mutation + step-up + audit                                                                            |
| Read public active pricing / quote                  | ✅                                | ✅                           | ✅                                                                              | ✅                       | Public routes; offers only active + offerable configs                                                       |
| See editor “from” estimate                          | —                                 | ✅                           | ✅                                                                              | ✅                       | Public quote endpoint; no admin data exposed                                                                |
| Checkout / create own order                         | own guest project only            | ✅ own projects              | ✅ own projects                                                                 | ✅ own projects          | Session/guest ownership + idempotency + saved pre-flight + active price recompute                           |
| Read own order / confirmation detail                | own guest order                   | ✅ own (incl. claimed guest) | own only                                                                        | own only (not admin API) | Owner/guest session check; IDOR returns 404                                                                 |
| Cancel order while awaiting payment                 | own guest order                   | ✅ own                       | ✅ own                                                                          | ✅ own                   | Ownership + status + lock release + audit                                                                   |
| Submit payment report                               | own guest order via session/phone | ✅ own via session/phone     | own only                                                                        | own only                 | Rate limit + one pending report + never changes status                                                      |
| Public track order by code + phone                  | ✅                                | ✅                           | ✅                                                                              | ✅                       | Anti-enumeration identical response; IP/code rate limits + lockout; no PII                                  |
| Internal staff order list/detail                    | —                                 | —                            | ✅ production fields only; no name/phone/email/delivery/price/payment/bank data | ✅                       | Admin role sees full data; designer response is field-redacted at API layer                                 |
| Change order status / reopen                        | —                                 | —                            | paid→in_progress/ready and back with reason                                     | ✅                       | Admin role + 2FA step-up; designer same-origin + transition subset + reason + revision + audit              |
| Production copy create/edit/reset                   | —                                 | —                            | ✅                                                                              | ✅                       | Staff role + same-origin + revision; admin step-up; customer snapshot never edited; reset archives old copy |
| Internal append-only order notes                    | —                                 | —                            | —                                                                               | ✅                       | Admin role + step-up + audit                                                                                |
| Erase customer personal data                        | —                                 | —                            | —                                                                               | ✅                       | Admin role + step-up + audit (metadata only, no prior PII)                                                  |
| Admin order CSV export                              | —                                 | —                            | —                                                                               | ✅                       | Admin role; contains phone/email; audited                                                                   |
| Admin order dashboard                               | —                                 | —                            | —                                                                               | ✅                       | Admin role                                                                                                  |
| Record/void payment, record refund, dismiss report  | —                                 | —                            | —                                                                               | ✅                       | Admin role + 2FA step-up + same-origin + integer santim + audit; never delete                               |
| Also: no customer PDF/print export route/button/API | —                                 | —                            | —                                                                               | —                        | Order detail viewer is read-only; no export route exists                                                    |

## Non-negotiable guards

1. **Last admin.** Demoting or disabling the last active admin returns `409`.
   A disabled admin does not count.
2. **No user enumeration.** Sign-in responses do not reveal whether an email is
   registered. Invitation acceptance and 2FA errors use generic messages.
3. **Step-up.** Role changes, disable/enable, invitations, and 2FA reset require
   `two_factor_verified_at` within the configured step-up window. Plain page
   reads and accepting your own invitation do not; a newly promoted account must
   still enrol/verify TOTP before the admin shell opens.
4. **Session invalidation.** Disabling an account or changing its role revokes
   its sessions. A reset of 2FA revokes every session except the acting admin's
   current session when resetting themselves.
5. **IDOR.** Every route with `:id` verifies that the target exists and that the
   caller is permitted to act on it. Admin user routes are admin-only; project
   routes use owner/guest checks; template routes check the staff role before
   writes; template and version ids are locked and validated inside the mutation.
6. **CSRF.** Admin mutations and invitation acceptance reject a cross-site
   `Origin`/`Sec-Fetch-Site` and rely on SameSite=Lax cookies. Browser mutations
   are same-origin; server actions forward the web origin explicitly.
7. **Audit.** Every admin/designer mutation writes actor, action, entity type,
   entity id, request id, and before/after where meaningful. Audit insert failure
   fails the mutation (user changes, invitation acceptance, 2FA enable/reset are
   written in the same transaction as the change).
8. **Login throttle.** Magic-link sends are limited to five per hashed email per
   15 minutes, with a 15-minute lock after the limit. 2FA verification is limited
   to five attempts per minute plus exponential backoff in `auth_attempts`.
9. **Data exposure.** Admin lists show account email, role, last sign-in and 2FA
   state only. Customer project access is limited to the owner, guest session or staff role and is audited on every staff open.
10. **Orders and PII.** Order contact phone/email/note, delivery, price/totals, payment rows, bank references, consent and audit are admin-only via `/v1/admin/orders*`. Designers get a narrowed `/v1/admin/orders*` payload containing only production fields; sensitive fields are absent from JSON. Designer order mutations are limited to status movement among payment_received/in_progress/ready with reasons (same-origin, revision, audited) and production-copy work. Customer order/confirmation endpoints require owner or guest-session ownership (orders claimed through linked guest session remain visible after sign-in). Public tracking returns only status data and a first-name initial. Order creation is transactional, idempotent, rate-limited and checks ownership, lock state, saved revision, server pre-flight and the customer-confirmed total against the active price list. Project lock checks run on saves, uploads, deletion, size/template/content/share mutations and duplicate creates an unlocked copy. Audit rows are written for creation, customer/admin cancellation, every status transition, payment record/void, refund and payment report submit/dismiss. No customer export route exists.
11. **Pricing privacy and integrity.** Designers without an admin grant receive
    `403` from pricing/CSV/version read APIs and a redacted `200` workspace
    overview with no price documents, versions, bank accounts, grants or audit
    rows. Granted designers are read-only. Price-list drafts are admin-only
    mutations; published price-list versions are immutable (API guard + DB
    trigger), and public quotes only read the active version and must pass
    print-catalog offerability. Payment bank accounts are admin-only and only
    active accounts are published publicly.
