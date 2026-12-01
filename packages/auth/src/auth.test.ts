import { describe, expect, it } from "vitest";

import {
  assertAdminTwoFactor,
  AuthorizationError,
  hasAtLeastRole,
  requireRole,
  requiresTwoFactorSetup,
} from "./roles";
import {
  AUTH_SESSION_COOKIE_NAMES,
  GUEST_COOKIE_NAME,
  hashOpaqueToken,
  parseCookieHeader,
} from "./tokens";
import { generateTwoFactorSecret } from "./two-factor";

describe("roles", () => {
  it("ranks guest < customer < designer < admin", () => {
    expect(hasAtLeastRole("admin", "designer")).toBe(true);
    expect(hasAtLeastRole("customer", "designer")).toBe(false);
    expect(hasAtLeastRole("guest", "guest")).toBe(true);
  });

  it("throws a 403 for insufficient roles", () => {
    expect(() => requireRole("customer", "admin")).toThrow(AuthorizationError);
    try {
      requireRole("customer", "admin");
    } catch (error) {
      expect(error).toMatchObject({ statusCode: 403, code: "forbidden" });
    }
  });

  it("requires admin 2FA by policy", () => {
    expect(requiresTwoFactorSetup({ role: "admin", twoFactorEnabled: false })).toBe(true);
    expect(requiresTwoFactorSetup({ role: "admin", twoFactorEnabled: true })).toBe(false);
    expect(requiresTwoFactorSetup({ role: "customer", twoFactorEnabled: false })).toBe(false);
    expect(() => assertAdminTwoFactor({ role: "admin", twoFactorEnabled: true })).not.toThrow();
    expect(() => assertAdminTwoFactor({ role: "admin", twoFactorEnabled: false })).toThrow(
      AuthorizationError,
    );
  });
});

describe("tokens and cookies", () => {
  it("hashes guest tokens one-way", () => {
    const token = "raw-guest-token";
    expect(hashOpaqueToken(token)).toHaveLength(64);
    expect(hashOpaqueToken(token)).not.toBe(token);
    expect(hashOpaqueToken(token)).toBe(hashOpaqueToken(token));
  });

  it("parses cookies and decodes values", () => {
    const cookies = parseCookieHeader(
      `a=1; ${GUEST_COOKIE_NAME}=abc%20def; ${AUTH_SESSION_COOKIE_NAMES[0]}=xyz; broken; empty=`,
    );
    expect(cookies.get(GUEST_COOKIE_NAME)).toBe("abc def");
    expect(cookies.get(AUTH_SESSION_COOKIE_NAMES[0])).toBe("xyz");
    expect(cookies.get("empty")).toBe("");
  });

  it("returns no cookies for an absent header", () => {
    expect(parseCookieHeader(undefined).size).toBe(0);
  });
});

describe("two-factor scaffold", () => {
  it("generates base32 TOTP secrets of adequate length", () => {
    const secret = generateTwoFactorSecret();
    expect(secret).toMatch(/^[A-Z2-7]+$/);
    expect(secret.length).toBeGreaterThanOrEqual(26);
    expect(() => generateTwoFactorSecret(8)).toThrow();
  });
});
