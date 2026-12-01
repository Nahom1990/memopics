import { Auth, type AuthConfig } from "@auth/core";
import { DrizzleAdapter } from "@auth/drizzle-adapter";
import type { EmailConfig } from "@auth/core/providers";
import { createTestDatabase, type TestDatabase } from "@photobook/db/test-utils";
import { accounts, sessions, users, verificationTokens } from "@photobook/db/schema";
import { resolveApiSession } from "@photobook/auth";
import { afterEach, describe, expect, it } from "vitest";

const databases: TestDatabase[] = [];

afterEach(async () => {
  await Promise.all(databases.splice(0).map((database) => database.close()));
});

function cookieHeader(response: Response): string {
  return response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .filter(Boolean)
    .join("; ");
}

function mergeCookies(...values: string[]): string {
  const pairs = new Map<string, string>();
  for (const value of values) {
    for (const part of value.split(";")) {
      const [name, ...rest] = part.trim().split("=");
      if (name && rest.length > 0) {
        pairs.set(name, rest.join("="));
      }
    }
  }
  return [...pairs.entries()].map(([name, value]) => `${name}=${value}`).join("; ");
}

describe("Auth.js email magic link flow", () => {
  it("creates the user, session and API-resolvable cookie", async () => {
    const database = await createTestDatabase();
    databases.push(database);

    let magicLink = "";
    const emailProvider: EmailConfig = {
      id: "email",
      type: "email",
      name: "Email",
      from: "Luma <no-reply@luma.test>",
      async sendVerificationRequest({ url }) {
        magicLink = url;
      },
    };

    const config: AuthConfig = {
      adapter: DrizzleAdapter(database.db, {
        usersTable: users,
        accountsTable: accounts,
        sessionsTable: sessions,
        verificationTokensTable: verificationTokens,
      }),
      basePath: "/api/auth",
      session: { strategy: "database" },
      secret: "test-only-auth-secret-at-least-32-characters",
      trustHost: true,
      providers: [emailProvider],
    };

    const base = "http://localhost:3000/api/auth";
    const csrfResponse = await Auth(new Request(`${base}/csrf`), config);
    const csrfBody = (await csrfResponse.json()) as { csrfToken: string };
    const csrfCookies = cookieHeader(csrfResponse);

    const signInResponse = await Auth(
      new Request(`${base}/signin/email`, {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          cookie: csrfCookies,
        },
        body: new URLSearchParams({
          csrfToken: csrfBody.csrfToken,
          email: "magic@luma.test",
          callbackUrl: "http://localhost:3000/",
        }),
      }),
      config,
    );

    expect(signInResponse.status).toBeLessThan(400);
    expect(magicLink).toContain("token=");
    const signInCookies = cookieHeader(signInResponse);

    const callbackResponse = await Auth(
      new Request(magicLink, {
        headers: { cookie: mergeCookies(csrfCookies, signInCookies) },
      }),
      config,
    );
    expect(callbackResponse.status).toBe(302);

    const sessionCookies = cookieHeader(callbackResponse);
    expect(sessionCookies).toContain("authjs.session-token=");

    const [createdUser] = await database.db.select().from(users);
    expect(createdUser).toMatchObject({ email: "magic@luma.test", role: "customer" });
    expect(await database.db.select().from(sessions)).toHaveLength(1);

    const resolved = await resolveApiSession(database.db, sessionCookies);
    expect(resolved).toMatchObject({
      kind: "user",
      email: "magic@luma.test",
      role: "customer",
    });
  });
});
