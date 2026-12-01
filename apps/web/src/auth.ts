import { DrizzleAdapter } from "@auth/drizzle-adapter";
import { claimGuestSession, GUEST_COOKIE_NAME } from "@photobook/auth";
import { getDatabase } from "@photobook/db";
import { accounts, sessions, users, verificationTokens } from "@photobook/db/schema";
import NextAuth, { type DefaultSession } from "next-auth";
import { cookies } from "next/headers";
import Google from "next-auth/providers/google";
import type { EmailConfig } from "next-auth/providers";
import { eq } from "drizzle-orm";

import { publicEnv, serverEnv } from "@/env";
import { getEmailProvider } from "@/lib/email";

export type UserRole = "customer" | "designer" | "admin";

declare module "next-auth" {
  interface User {
    role?: UserRole;
  }

  interface Session {
    user: {
      id: string;
      role: UserRole;
    } & DefaultSession["user"];
  }
}

const database = getDatabase().db;

const emailProvider: EmailConfig = {
  id: "email",
  type: "email",
  name: "Email",
  from: serverEnv.EMAIL_FROM,
  maxAge: 15 * 60,
  async sendVerificationRequest({ identifier, url }) {
    await getEmailProvider().sendMagicLink({
      to: identifier,
      url,
      brandName: publicEnv.NEXT_PUBLIC_BRAND_NAME,
    });
  },
};

const providers = [
  emailProvider,
  ...(serverEnv.GOOGLE_CLIENT_ID && serverEnv.GOOGLE_CLIENT_SECRET
    ? [
        Google({
          clientId: serverEnv.GOOGLE_CLIENT_ID,
          clientSecret: serverEnv.GOOGLE_CLIENT_SECRET,
        }),
      ]
    : []),
];

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: DrizzleAdapter(database, {
    usersTable: users,
    accountsTable: accounts,
    sessionsTable: sessions,
    verificationTokensTable: verificationTokens,
  }),
  session: { strategy: "database" },
  secret: serverEnv.AUTH_SECRET,
  trustHost: serverEnv.AUTH_TRUST_HOST,
  providers,
  pages: {
    signIn: "/signin",
    verifyRequest: "/verify-request",
    error: "/auth/error",
  },
  callbacks: {
    async signIn({ user }) {
      if (!user.email) {
        return true;
      }

      const userId =
        user.id ??
        (await database
          .select({ id: users.id })
          .from(users)
          .where(eq(users.email, user.email))
          .limit(1)
          .then((rows) => rows[0]?.id));

      const cookieStore = await cookies();
      const guestToken = cookieStore.get(GUEST_COOKIE_NAME)?.value;

      if (userId && guestToken) {
        await claimGuestSession(database, guestToken, userId);
        try {
          cookieStore.delete(GUEST_COOKIE_NAME);
        } catch {
          // The claim already succeeded. Cookie deletion is best-effort in the
          // Auth.js callback context; the guest cookie expires on its own.
        }
      }

      return true;
    },
    async session({ session, user }) {
      if (session.user) {
        session.user.id = user.id;
        session.user.role = (user.role as UserRole | undefined) ?? "customer";
      }
      return session;
    },
  },
});
