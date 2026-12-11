import { createStarterDocument } from "@photobook/document";
import { projectShareLinks } from "@photobook/db/schema";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { createTestApp, type TestApp } from "./test-helpers";

function guestToken(response: { headers: Record<string, unknown> }): string {
  const header = response.headers["set-cookie"];
  const value = Array.isArray(header) ? header[0] : header;
  const match = typeof value === "string" ? /luma_guest=([^;]+)/.exec(value) : null;
  if (!match?.[1]) throw new Error("No guest cookie in response");
  return decodeURIComponent(match[1]);
}

async function projectFor(app: TestApp["app"]): Promise<{ id: string; cookie: string }> {
  const response = await app.inject({
    method: "POST",
    url: "/v1/projects",
    headers: { "idempotency-key": `share-${crypto.randomUUID()}` },
    payload: {
      templateSlug: "custom-blank-classic",
      config: { size: "20x20", binding: "hardcover", cover: "photo-wrap", pageCount: 24 },
    },
  });
  expect(response.statusCode).toBe(201);
  return {
    id: response.json<{ id: string }>().id,
    cookie: `luma_guest=${guestToken(response)}`,
  };
}

async function saveDocument(app: TestApp["app"], projectId: string, cookie: string) {
  const document = createStarterDocument({
    projectId,
    title: "Shared book",
    config: { size: "20x20", binding: "hardcover", cover: "photo-wrap", pageCount: 24 },
    photos: [],
    now: "2026-12-05T00:00:00.000Z",
  });
  const response = await app.inject({
    method: "PUT",
    url: `/v1/projects/${projectId}/document`,
    headers: { cookie, "if-match": "0" },
    payload: { document },
  });
  expect(response.statusCode).toBe(200);
}

async function createShare(
  app: TestApp["app"],
  project: { id: string; cookie: string },
): Promise<{ id: string; token: string; url: string; expiresAt: string }> {
  const response = await app.inject({
    method: "POST",
    url: `/v1/projects/${project.id}/share`,
    headers: { cookie: project.cookie },
    payload: { expiresInDays: 7 },
  });
  expect(response.statusCode).toBe(201);
  return response.json();
}

describe("share links API", () => {
  it("creates an unguessable token and stores only its hash", async () => {
    const test = await createTestApp();
    try {
      const project = await projectFor(test.app);
      await saveDocument(test.app, project.id, project.cookie);
      const share = await createShare(test.app, project);
      expect(share.token.length).toBeGreaterThanOrEqual(40);
      expect(share.url.endsWith(`/share/${share.token}`)).toBe(true);
      expect(new Date(share.expiresAt).getTime()).toBeGreaterThan(Date.now());

      const [row] = await test.database.db
        .select()
        .from(projectShareLinks)
        .where(eq(projectShareLinks.id, share.id));
      expect(row?.tokenHash).not.toBe(share.token);
      expect(row?.tokenHash).toMatch(/^[0-9a-f]{64}$/);
      expect(row?.tokenPrefix).toBe(share.token.slice(0, 10));
    } finally {
      await test.close();
    }
  });

  it("serves a read-only preview without originals, EXIF or face boxes", async () => {
    const test = await createTestApp();
    try {
      const project = await projectFor(test.app);
      await saveDocument(test.app, project.id, project.cookie);
      const share = await createShare(test.app, project);
      const response = await test.app.inject({
        method: "GET",
        url: `/v1/share/${share.token}`,
      });
      expect(response.statusCode).toBe(200);
      expect(response.headers["x-robots-tag"]).toContain("noindex");
      expect(response.headers["cache-control"]).toContain("no-store");
      const body = response.json<{
        title: string;
        document: Record<string, unknown>;
        photos: Array<{ url: string }>;
      }>();
      expect(body.title.length).toBeGreaterThan(0);
      const serialised = JSON.stringify(body.document);
      expect(serialised).not.toContain("originalKey");
      expect(serialised).not.toContain("editKey");
      expect(serialised).not.toContain("previewKey");
      expect(serialised).not.toContain("exif");
      expect(serialised).not.toContain("faceBoxes");
      expect(serialised).not.toContain("milestones");
      for (const photo of body.photos) {
        expect(photo.url).toContain("http");
      }
    } finally {
      await test.close();
    }
  });

  it("revokes a link so it stops resolving", async () => {
    const test = await createTestApp();
    try {
      const project = await projectFor(test.app);
      await saveDocument(test.app, project.id, project.cookie);
      const share = await createShare(test.app, project);
      const revoked = await test.app.inject({
        method: "DELETE",
        url: `/v1/projects/${project.id}/share/${share.id}`,
        headers: { cookie: project.cookie },
      });
      expect(revoked.statusCode).toBe(200);
      expect(revoked.json<{ revoked: boolean }>().revoked).toBe(true);
      const response = await test.app.inject({
        method: "GET",
        url: `/v1/share/${share.token}`,
      });
      expect(response.statusCode).toBe(404);
    } finally {
      await test.close();
    }
  });

  it("expires a link", async () => {
    const test = await createTestApp();
    try {
      const project = await projectFor(test.app);
      await saveDocument(test.app, project.id, project.cookie);
      const share = await createShare(test.app, project);
      await test.database.db
        .update(projectShareLinks)
        .set({ expiresAt: new Date(Date.now() - 1000) })
        .where(eq(projectShareLinks.id, share.id));
      const response = await test.app.inject({
        method: "GET",
        url: `/v1/share/${share.token}`,
      });
      expect(response.statusCode).toBe(404);
    } finally {
      await test.close();
    }
  });

  it("prevents IDOR across projects and cookies", async () => {
    const test = await createTestApp();
    try {
      const first = await projectFor(test.app);
      const second = await projectFor(test.app);
      await saveDocument(test.app, first.id, first.cookie);
      const share = await createShare(test.app, first);

      const wrongCookie = await test.app.inject({
        method: "DELETE",
        url: `/v1/projects/${first.id}/share/${share.id}`,
        headers: { cookie: second.cookie },
      });
      expect(wrongCookie.statusCode).toBe(404);

      await saveDocument(test.app, second.id, second.cookie);
      const wrongShare = await test.app.inject({
        method: "DELETE",
        url: `/v1/projects/${second.id}/share/${share.id}`,
        headers: { cookie: second.cookie },
      });
      expect(wrongShare.statusCode).toBe(404);

      const stillWorks = await test.app.inject({
        method: "GET",
        url: `/v1/share/${share.token}`,
      });
      expect(stillWorks.statusCode).toBe(200);
    } finally {
      await test.close();
    }
  });

  it("lists links without exposing tokens and refuses unauthenticated creation", async () => {
    const test = await createTestApp();
    try {
      const project = await projectFor(test.app);
      await saveDocument(test.app, project.id, project.cookie);
      await createShare(test.app, project);
      const list = await test.app.inject({
        method: "GET",
        url: `/v1/projects/${project.id}/share`,
        headers: { cookie: project.cookie },
      });
      expect(list.statusCode).toBe(200);
      const body = list.json<{ enabled: boolean; items: Array<Record<string, unknown>> }>();
      expect(body.enabled).toBe(true);
      expect(body.items).toHaveLength(1);
      expect(body.items[0]).not.toHaveProperty("token");
      expect(body.items[0]).not.toHaveProperty("tokenHash");

      const unauthenticated = await test.app.inject({
        method: "POST",
        url: `/v1/projects/${project.id}/share`,
        payload: {},
      });
      expect(unauthenticated.statusCode).toBe(404);
    } finally {
      await test.close();
    }
  });

  it("requires a saved design before sharing", async () => {
    const test = await createTestApp();
    try {
      const project = await projectFor(test.app);
      const response = await test.app.inject({
        method: "POST",
        url: `/v1/projects/${project.id}/share`,
        headers: { cookie: project.cookie },
        payload: {},
      });
      expect(response.statusCode).toBe(404);
    } finally {
      await test.close();
    }
  });
});
