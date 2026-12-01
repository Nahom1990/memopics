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
  readonly code: "not_authenticated" | "forbidden" | "two_factor_required";

  constructor(
    statusCode: 401 | 403,
    code: "not_authenticated" | "forbidden" | "two_factor_required",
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

export interface TwoFactorUser {
  role: "customer" | "designer" | "admin";
  twoFactorEnabled: boolean;
}

/** Admin 2FA is required by policy; the enforcement flow is built in Phase 9. */
export function requiresTwoFactorSetup(user: TwoFactorUser): boolean {
  return user.role === "admin" && !user.twoFactorEnabled;
}

export function assertAdminTwoFactor(user: TwoFactorUser): void {
  if (requiresTwoFactorSetup(user)) {
    throw new AuthorizationError(
      403,
      "two_factor_required",
      "Admin accounts must enable two-factor authentication before using admin routes.",
    );
  }
}
