# ADR 0037: Public order tracking without enumeration

- **Status:** Accepted for Phase 8 Stage B
- **Decision:** `/track` requires both order code and the phone number used at checkout. Both are normalised (code by Crockford parser/check character, phone to E.164 by `libphonenumber-js` using the configured default country). Unknown code, invalid code, wrong phone and invalid phone all return the same 404 detail (`We could not find an order with those details.`) with constant-work hash comparison and a short floor delay. Responses expose only the code, status/status explanation data, first-name initial, dates, amounts, public bank instructions, customer-safe timeline events and pending-report flag — never full name, phone, email, note or address.
- **Abuse limits:** Fastify rate-limits per IP; repeated failures are tracked per code and per IP+code in `auth_attempts`, with a short lockout returning generic 429 and `Retry-After`.
- **Privacy:** `/track` and order pages are `noindex`. Confirmation/detail APIs require the owning signed-in account or the originating guest session; guest orders can later be claimed via guest-session linkage.
