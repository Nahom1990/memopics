import { randomBytes } from "node:crypto";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/**
 * Generate a 160-bit base32 TOTP secret. The setup/verify flow is implemented in
 * Phase 9; this keeps admin 2FA a real scaffold rather than a boolean only.
 */
export function generateTwoFactorSecret(byteLength = 20): string {
  if (byteLength < 16) {
    throw new Error("TOTP secrets must be at least 128 bits.");
  }

  const bytes = randomBytes(byteLength);
  let bits = 0;
  let value = 0;
  let output = "";

  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }

  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }

  return output;
}
