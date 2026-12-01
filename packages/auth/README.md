# @photobook/auth

Shared, framework-free auth domain used by the Next.js Auth.js route and the
Fastify API.

- RBAC roles: guest, customer, designer, admin.
- Opaque guest sessions hashed at rest, with claim-on-signup.
- API session resolution from Auth.js cookies or the guest cookie.
- `EmailProvider` abstraction: Mailpit/SMTP for local development, Resend for
  production. Templates never log magic-link tokens.
- Admin 2FA policy scaffold; the TOTP UI/enforcement lands in Phase 9.
