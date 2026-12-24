# ADR 0034: Customer-visible order codes

- **Status:** Accepted for Phase 8 Stage B
- **Decision:** Order codes use the shop prefix (default `LUMA`), eight payload characters of Crockford Base32 (40 bits from `crypto.randomBytes`) and one visible check character. The canonical form is `LUMA-XXXX-XXXX-C`. The parser uppercases, removes spaces and dashes, accepts Crockford ambiguous input (`I`/`L` → `1`, `O` → `0`) in the payload/check portion, and verifies the check character. The internal UUID remains the database key.
- **Why:** Customer-readable codes shareable over the phone while retaining at least 40 bits of randomness and typo detection; sequential numbers would leak order volume. A database unique constraint plus collision retry protects generation.
- **Consequences:** Codes are not exactly four-four characters because the check character is visible; support copy and tracking instructions show the full code. Prefix changes are shop settings; parsing requires the current prefix.
