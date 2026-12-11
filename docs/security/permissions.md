# Permission matrix

- **Status:** Active for Phase 5B-1; template rows marked 5B-2 are the agreed
  target.
- **Source of truth:** `@photobook/auth` role ranks, API route guards and the
  `/admin` server layout.
- **Rule:** authentication only proves who you are. Every mutation also checks
  role, resource ownership, and (for staff) a recent TOTP step-up.

## Roles

| Role       | Meaning                                                                                                                                                                |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `guest`    | Anonymous browser with an optional guest session. Can create a draft and upload photos for that guest session only.                                                    |
| `customer` | Signed-in book owner. Can manage their own projects and choose a published template.                                                                                   |
| `designer` | Staff. Can see the admin dashboard and (from 5B-2) draft/submit templates and edit assigned customer projects. Cannot manage users, publish, unpublish or hard-delete. |
| `admin`    | Full staff role. Can invite/change/disable users, reset 2FA, publish/unpublish/archive/delete templates, and read the audit log.                                       |

`admin` includes every `designer` capability. `designer` includes every
`customer` capability. Ownership checks still apply to customer projects.

## Capability matrix

| Capability                              | Guest | Customer | Designer          | Admin             | Enforcement                                    |
| --------------------------------------- | ----- | -------- | ----------------- | ----------------- | ---------------------------------------------- |
| Browse public catalog / template detail | ✅    | ✅       | ✅                | ✅                | Public API, no session                         |
| Create/own a guest project              | ✅    | —        | —                 | —                 | Guest session + project owner check            |
| Create/own a signed-in project          | —     | ✅       | ✅                | ✅                | Session user id + owner check                  |
| Edit own project/document               | —     | ✅       | ✅                | ✅                | `requireProjectAccess`                         |
| Start from a published template         | ✅    | ✅       | ✅                | ✅                | Template status = `published`                  |
| Admin dashboard                         | —     | —        | ✅ read           | ✅ read           | `requireStaffShell`                            |
| Staff sign-in                           | —     | —        | magic link + TOTP | magic link + TOTP | `requireApiRole(…, "designer")`                |
| Template draft (5B-2)                   | —     | —        | ✅                | ✅                | Designer route + step-up depending on action   |
| Submit template for review (5B-2)       | —     | —        | ✅                | ✅                | Designer route                                 |
| Publish / unpublish template (5B-2)     | —     | —        | —                 | ✅                | Admin mutation + fresh step-up                 |
| Archive / soft-delete template (5B-2)   | —     | —        | —                 | ✅                | Admin mutation + fresh step-up                 |
| Hard-delete never-used draft (5B-2)     | —     | —        | —                 | ✅                | Admin mutation + ownership/usage check         |
| Roll back template version (5B-2)       | —     | —        | —                 | ✅                | Admin mutation + audit                         |
| Edit catalog groups/series (5B-2)       | —     | —        | draft only        | ✅                | Role + step-up for publish-affecting changes   |
| Asset library upload/edit (5B-2)        | —     | —        | ✅ draft          | ✅                | Licence validation + SVG sanitisation          |
| View/assign customer project (5B-2)     | —     | own only | ✅ explicit grant | ✅                | Project access check + designer banner         |
| List users                              | —     | —        | —                 | ✅                | `GET /v1/admin/users`                          |
| Invite designer/admin                   | —     | —        | —                 | ✅                | `POST /v1/admin/invitations` + step-up         |
| Accept own invitation                   | —     | ✅       | ✅                | ✅                | Signed-in email must match invitation          |
| Change role                             | —     | —        | —                 | ✅                | `PATCH /v1/admin/users/:id` + step-up          |
| Disable/enable account                  | —     | —        | —                 | ✅                | `PATCH /v1/admin/users/:id` + step-up          |
| Reset another user's 2FA                | —     | —        | —                 | ✅                | `POST /v1/admin/users/:id/reset-2fa` + step-up |
| View audit log                          | —     | —        | —                 | ✅                | `GET /v1/admin/audit`                          |
| Change site settings (later)            | —     | —        | —                 | ✅                | Admin-only + audit                             |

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
   routes use owner/guest checks; template routes in 5B-2 will check designer
   assignment/role before writes.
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
   state only. Customer project views in 5B-2 expose the minimum needed to
   support the request and label designer access.
