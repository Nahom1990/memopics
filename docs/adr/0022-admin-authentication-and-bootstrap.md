# 0022 — Admin bootstrap and mandatory staff 2FA

- **Status:** Accepted
- **Date:** 2026-12-11
- **Phase:** 5B-1

## Context

The product has `customer`, `designer` and `admin` roles, but until Phase 5B
there was no supported way to create the first admin, no admin UI, and no real
second factor. The `two_factor_enabled` boolean was only a gate: there was no
TOTP verifier, enrolment, recovery codes, step-up or reset path. A database-only
admin account with the boolean flipped on would either be locked out or treated
as protected by security theatre.

Admin and designer accounts can change catalog data, see customer projects and
publish or remove storefront content. The bootstrap path must not introduce
default credentials, an admin signup page or a shared login. The first account
must be created deliberately on the server, and every later staff account must
pass a real second factor.

## Decision

### First admin

`pnpm admin:create --email owner@example.com` is the only bootstrap path.

- It refuses when any admin already exists. Later admins are invited from the
  Users screen.
- It creates the user (or promotes an existing customer with that email) and a
  single-use setup token. Only the token hash is stored; it expires after 30
  minutes by default (`ADMIN_SETUP_TTL_MINUTES`).
- The command prints the setup URL to the terminal. The URL is deliberately not
  emailed or logged by the application.
- Opening the URL consumes the token and creates an ordinary database session
  with no verified second factor, then redirects to `/admin/2fa/setup`. The
  admin shell remains inaccessible until TOTP is enrolled.

### Staff sign-in and 2FA

- Email magic link remains the first factor. There is no admin password or
  signup.
- `admin` and `designer` roles must have TOTP enabled. The session, not just the
  user row, carries `two_factor_verified_at`; admin routes require both.
- TOTP is RFC 6238, SHA-1, six digits, 30 seconds, with one time step of drift.
  Secrets are encrypted at rest with AES-256-GCM using a key derived from
  `AUTH_SECRET`. The plaintext secret is returned only to the enrolment screen.
- Enrolment returns ten single-use recovery codes. Only keyed HMAC hashes are
  stored. Codes are shown once and consumed transactionally.
- Sensitive mutations (roles, disable/enable, invitations, 2FA reset) require a
  step-up within `ADMIN_2FA_STEP_UP_MINUTES` (default 10 minutes). A stale
  session gets `403 reauth_required` and must verify again.
- Repeated bad codes are rate-limited and backed off in `auth_attempts`
  (default: five failures, then exponential lockout capped at one hour).
- Magic-link sends are limited to five per hashed email per 15 minutes, then
  locked for 15 minutes. The send path fails silently to the generic
  "check your email" screen so the throttle cannot be used for enumeration.
- An admin can reset another person's 2FA. The reset clears the secret and
  recovery codes, revokes that user's sessions, and writes an audit entry.
- Admin and designer sessions have configurable idle and absolute lifetimes,
  shorter than customer sessions. Disabling an account invalidates its sessions
  immediately.
- The last active admin cannot be demoted or disabled.
- All admin mutations are same-origin (API Origin allowlist plus SameSite=Lax
  cookies) and write `audit_log` entries with actor, action, entity, before/after
  values and request id. `/admin` is `noindex`.

## Consequences

- `AUTH_SECRET` is a required production secret. Rotating it invalidates
  existing TOTP secrets and requires re-enrolment.
- A setup link is a bearer secret. It must be opened on the deployment and not
  pasted into tickets, chat or source control.
- There is no self-service recovery. A second admin is the recovery path; if the
  only admin loses both authenticator and recovery codes, the bootstrap command
  intentionally refuses and the operator must follow a documented database
  recovery procedure.
- Email delivery outages block invitations but not existing sign-in or 2FA.
- The API and web share the same database session table, so both enforce the
  same verification timestamp. The web guard applies the idle policy; API admin
  routes apply it again on every request.
- Phase 5B-2 designer project access must reuse `requireApiRole(…, "designer")`
  and the step-up helper rather than defining a second authorization path.

## Alternatives considered

- **Default admin password or seeded admin:** rejected; unsafe and hard to
  rotate.
- **Admin signup page:** rejected; anyone who knows the URL could request access
  and the first account would be raceable.
- **TOTP secret stored in plaintext:** rejected; a database leak would defeat the
  second factor.
- **Long-lived staff sessions without step-up:** rejected; a stolen browser
  session could silently rewrite roles or reset another admin's 2FA.
