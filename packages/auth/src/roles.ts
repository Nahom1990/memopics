export const AUTH_ROLES = ["guest", "customer", "designer", "admin"] as const;

export type AuthRole = (typeof AUTH_ROLES)[number];

export const ROLE_RANK: Record<AuthRole, number> = {
  guest: 0,
  customer: 10,
  designer: 20,
  admin: 30,
};

export class AuthorizationError extends Error {
  readonly statusCode: 401 | 403;
  readonly code: "not_authenticated" | "forbidden" | "two_factor_required" | "reauth_required";

  constructor(
    statusCode: 401 | 403,
    code: "not_authenticated" | "forbidden" | "two_factor_required" | "reauth_required",
    message: string,
  ) {
    super(message);
    this.name = "AuthorizationError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function hasAtLeastRole(actual: AuthRole, required: AuthRole): boolean {
  return ROLE_RANK[actual] >= ROLE_RANK[required];
}

export function requireRole(actual: AuthRole, required: AuthRole): void {
  if (!hasAtLeastRole(actual, required)) {
    throw new AuthorizationError(403, "forbidden", `Requires the ${required} role.`);
  }
}

export function isAdmin(role: AuthRole): boolean {
  return role === "admin";
}

export function isPrivilegedRole(role: AuthRole): role is "designer" | "admin" {
  return role === "designer" || role === "admin";
}

export interface TwoFactorUser {
  role: "customer" | "designer" | "admin";
  twoFactorEnabled: boolean;
  twoFactorVerifiedAt?: Date | null;
}

/**
 * Admin and designer accounts must enrol TOTP. A boolean alone is never
 * treated as proof: the current session must also have a verified timestamp.
 */
export function requiresTwoFactorSetup(user: TwoFactorUser): boolean {
  return isPrivilegedRole(user.role) && !user.twoFactorEnabled;
}

export function assertAdminTwoFactor(user: TwoFactorUser): void {
  if (user.role !== "admin") return;
  if (!user.twoFactorEnabled) {
    throw new AuthorizationError(
      403,
      "two_factor_required",
      "Admin accounts must enable two-factor authentication before using admin routes.",
    );
  }
}

export function assertTwoFactorVerified(user: TwoFactorUser, now: Date = new Date()): void {
  if (!isPrivilegedRole(user.role)) return;
  if (!user.twoFactorEnabled) {
    throw new AuthorizationError(
      403,
      "two_factor_required",
      "This staff area needs two-factor authentication. Enrol an authenticator before continuing.",
    );
  }
  if (!user.twoFactorVerifiedAt || user.twoFactorVerifiedAt > now) {
    throw new AuthorizationError(
      403,
      "two_factor_required",
      "Verify your authenticator code to continue.",
    );
  }
}

/** Sensitive mutations require a recent 2FA step-up, not just an old session. */
export function assertRecentStepUp(
  user: TwoFactorUser,
  minutes: number,
  now: Date = new Date(),
): void {
  if (!isPrivilegedRole(user.role)) return;
  if (!user.twoFactorVerifiedAt) {
    throw new AuthorizationError(
      403,
      "reauth_required",
      "Verify your authenticator code again to continue.",
    );
  }
  const ageMs = now.getTime() - user.twoFactorVerifiedAt.getTime();
  if (ageMs > Math.max(1, minutes) * 60_000) {
    throw new AuthorizationError(
      403,
      "reauth_required",
      "This action needs a fresh two-factor verification.",
    );
  }
}
