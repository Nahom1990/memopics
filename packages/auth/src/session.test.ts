import { afterEach, describe, expect, it } from "vitest";

import { users, sessions } from "@photobook/db/schema";
import { createTestDatabase, type TestDatabase } from "@photobook/db/test-utils";

import {
  claimGuestSession,
  createGuestSession,
  resolveGuestSession,
  touchGuestSession,
} from "./guest";
import { requireApiRole, requireUser, resolveApiSession, serializeApiSession } from "./session";
import { GUEST_COOKIE_NAME } from "./tokens";

const databases: TestDatabase[] = [];

async function database() {
  const db = await createTestDatabase();
  databases.push(db);
  return db;
}

afterEach(async () => {
  await Promise.all(databases.splice(0).map((db) => db.close()));
});

describe("guest sessions", () => {
  it("creates an opaque token and stores only its hash", async () => {
    const { db } = await database();
    const created = await createGuestSession(db, { ttlDays: 30, metadata: { source: "test" } });

    expect(created.token).not.toBe(created.session.tokenHash);
    expect(created.session.userId).toBeNull();
    expect(await resolveGuestSession(db, created.token)).toMatchObject({
      id: created.session.id,
      metadata: { source: "test" },
    });
  });

  it("claims a guest once and rejects a second claim", async () => {
    const { db } = await database();
    const [user] = await db.insert(users).values({ email: "claim@luma.test" }).returning();
    const created = await createGuestSession(db, { ttlDays: 30 });

    const claimed = await claimGuestSession(db, created.token, user!.id);
    expect(claimed?.userId).toBe(user!.id);
    expect(await claimGuestSession(db, created.token, user!.id)).toBeUndefined();
    await touchGuestSession(db, created.session.id);
  });

  it("rejects expired guest tokens", async () => {
    const { db } = await database();
    const created = await createGuestSession(db, { ttlDays: 1 });
    expect(
      await resolveGuestSession(db, created.token, new Date(Date.now() + 2 * 86_400_000)),
    ).toBe(undefined);
  });
});

describe("resolveApiSession", () => {
  it("resolves an Auth.js user session with its role", async () => {
    const { db } = await database();
    const [user] = await db
      .insert(users)
      .values({ email: "designer@luma.test", role: "designer", twoFactorEnabled: true })
      .returning();
    await db.insert(sessions).values({
      sessionToken: "session-token",
      userId: user!.id,
      expires: new Date(Date.now() + 60_000),
      twoFactorVerifiedAt: new Date(),
    });

    const session = await resolveApiSession(db, "authjs.session-token=session-token");
    expect(session).toMatchObject({
      kind: "user",
      userId: user!.id,
      email: "designer@luma.test",
      role: "designer",
      twoFactorEnabled: true,
    });
    expect(requireApiRole(session, "designer").kind).toBe("user");
    expect(() => requireApiRole(session, "admin")).toThrow();
    expect(serializeApiSession(session)).toMatchObject({
      kind: "user",
      role: "designer",
      user: { id: user!.id, email: "designer@luma.test", role: "designer" },
    });
  });

  it("resolves a guest cookie and falls back to anonymous", async () => {
    const { db } = await database();
    const created = await createGuestSession(db, { ttlDays: 30 });

    const guest = await resolveApiSession(
      db,
      `${GUEST_COOKIE_NAME}=${encodeURIComponent(created.token)}`,
    );
    expect(guest).toMatchObject({ kind: "guest", guestSessionId: created.session.id });
    expect(serializeApiSession(guest)).toEqual({
      kind: "guest",
      role: "guest",
      guestSessionId: created.session.id,
    });

    expect(await resolveApiSession(db, undefined)).toEqual({
      kind: "anonymous",
      role: "guest",
    });
  });

  it("requires sign-in for user-only helpers", async () => {
    const { db } = await database();
    const anonymous = await resolveApiSession(db, undefined);
    expect(() => requireUser(anonymous)).toThrow();
    expect(() => requireApiRole(anonymous, "customer")).toThrow();
  });

  it("blocks admins until 2FA is enabled", async () => {
    const { db } = await database();
    const [user] = await db
      .insert(users)
      .values({ email: "admin@luma.test", role: "admin" })
      .returning();
    await db.insert(sessions).values({
      sessionToken: "admin-token",
      userId: user!.id,
      expires: new Date(Date.now() + 60_000),
    });

    const session = await resolveApiSession(db, "authjs.session-token=admin-token");
    expect(session.kind).toBe("user");
    expect(() => requireApiRole(session, "admin")).toThrow("two-factor");
  });
});
