import { describe, expect, it } from "vitest";

import {
  buildTotpUri,
  decryptTwoFactorSecret,
  encryptTwoFactorSecret,
  generateRecoveryCodes,
  generateTotpCode,
  generateTwoFactorSecret,
  hashRecoveryCode,
  normaliseRecoveryCode,
  verifyTotpCode,
} from "./two-factor";

const key = "test-only-auth-secret-at-least-32-characters";

describe("TOTP", () => {
  it("matches the RFC 6238 SHA-1 vector", () => {
    const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
    expect(generateTotpCode(secret, 59_000, 30, 8)).toBe("94287082");
    expect(verifyTotpCode(secret, "94287082", { timestampMs: 59_000, digits: 8 })).toBe(true);
  });

  it("allows one time step of clock drift but rejects older codes", () => {
    const secret = generateTwoFactorSecret();
    const code = generateTotpCode(secret, 1_700_000_000_000);
    expect(verifyTotpCode(secret, code, { timestampMs: 1_700_000_030_000 })).toBe(true);
    expect(verifyTotpCode(secret, code, { timestampMs: 1_700_000_090_000 })).toBe(false);
    expect(verifyTotpCode(secret, "12345", { timestampMs: 1_700_000_000_000 })).toBe(false);
  });

  it("builds a scannable otpauth URI", () => {
    const uri = buildTotpUri({
      secret: "GEZDGNBVGY3TQOJQ",
      email: "owner@luma.test",
      issuer: "Luma",
    });
    expect(uri).toContain("otpauth://totp/");
    expect(uri).toContain("issuer=Luma");
    expect(uri).toContain("secret=GEZDGNBVGY3TQOJQ");
  });
});

describe("2FA secret encryption", () => {
  it("round-trips and detects tampering", () => {
    const secret = generateTwoFactorSecret();
    const encrypted = encryptTwoFactorSecret(secret, key);
    expect(encrypted).not.toContain(secret);
    expect(decryptTwoFactorSecret(encrypted, key)).toBe(secret);
    expect(() => decryptTwoFactorSecret(encrypted, `${key}-different`)).toThrow();
    expect(() => decryptTwoFactorSecret("plaintext", key)).toThrow();
  });
});

describe("recovery codes", () => {
  it("generates unique single-use hashes without storing plaintext", () => {
    const result = generateRecoveryCodes(10, key);
    expect(result.codes).toHaveLength(10);
    expect(new Set(result.codes).size).toBe(10);
    expect(new Set(result.hashes).size).toBe(10);
    expect(result.codes.every((code) => /^[A-Z0-9]{5}-[A-Z0-9]{5}$/.test(code))).toBe(true);
    expect(result.hashes).not.toContain(result.codes[0]);
    for (const code of result.codes) {
      expect(hashRecoveryCode(code, key)).toBe(hashRecoveryCode(normaliseRecoveryCode(code), key));
    }
  });
});
