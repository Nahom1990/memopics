import "server-only";

import {
  isPrivilegedRole,
  resolveApiSession,
  type SessionPolicyOptions,
  type UserSession,
} from "@photobook/auth";
import { getDatabase } from "@photobook/db";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";

import { serverEnv } from "@/env";

export function sessionPolicy(): SessionPolicyOptions {
  return {
    admin: {
      idleMinutes: serverEnv.ADMIN_SESSION_IDLE_MINUTES,
      maxHours: serverEnv.ADMIN_SESSION_MAX_HOURS,
    },
    designer: {
      idleMinutes: serverEnv.DESIGNER_SESSION_IDLE_MINUTES,
      maxHours: serverEnv.DESIGNER_SESSION_MAX_HOURS,
    },
  };
}

export async function getSignedInSession(): Promise<UserSession | null> {
  const cookieStore = await cookies();
  const session = await resolveApiSession(
    getDatabase().db,
    cookieStore.toString(),
    new Date(),
    sessionPolicy(),
  );
  return session.kind === "user" ? session : null;
}

export type StaffSession = UserSession & { role: "designer" | "admin" };

export async function requireStaffSession(): Promise<StaffSession> {
  const session = await getSignedInSession();
  if (!session) {
    redirect("/signin?callbackUrl=/admin");
  }
  if (!isPrivilegedRole(session.role)) {
    notFound();
  }
  return session as StaffSession;
}

/** Guard for the protected admin shell. 2FA is mandatory for both staff roles. */
export async function requireStaffShell(): Promise<StaffSession> {
  const session = await requireStaffSession();
  if (!session.twoFactorEnabled) {
    redirect("/admin/2fa/setup");
  }
  if (!session.twoFactorVerifiedAt) {
    redirect("/admin/2fa");
  }
  return session;
}

export async function requireAdminShell(): Promise<StaffSession & { role: "admin" }> {
  const session = await requireStaffShell();
  if (session.role !== "admin") {
    notFound();
  }
  return session as StaffSession & { role: "admin" };
}

export function sessionCookieName(authUrl: string): string {
  return authUrl.startsWith("https://") ? "__Secure-authjs.session-token" : "authjs.session-token";
}
