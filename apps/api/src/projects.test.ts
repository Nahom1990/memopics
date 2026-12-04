import { photos } from "@photobook/db/schema";
import { describe, expect, it } from "vitest";

import { createTestApp, signInUser, type TestApp } from "./test-helpers";

function guestToken(response: { headers: Record<string, unknown> }): string {
  const header = response.headers["set-cookie"];
  const value = Array.isArray(header) ? header[0] : header;
  const match = typeof value === "string" ? /luma_guest=([^;]+)/.exec(value) : null;
  if (!match?.[1]) throw new Error("No guest cookie in response");
  return decodeURIComponent(match[1]);
}

async function createGuestProject(
  app: TestApp["app"],
  key = `project-${crypto.randomUUID()}`,
): Promise<{ id: string; token: string }> {
  const response = await app.inject({
    method: "POST",
    url: "/v1/projects",
    headers: { "idempotency-key": key },
    payload: {
      templateSlug: "custom-blank-classic",
      config: { size: "20x20", binding: "hardcover", cover: "photo-wrap", pageCount: 24 },
    },
  });
  expect(response.statusCode).toBe(201);
  return { id: response.json<{ id: string }>().id, token: guestToken(response) };
}

describe("projects and uploads authorization", () => {
  it("creates a guest project and exposes config without internal GPS or keys", async () => {
    const test = await createTestApp();
    try {
      const project = await createGuestProject(test.app);
      const detail = await test.app.inject({
        method: "GET",
        url: `/v1/projects/${project.id}`,
        headers: { cookie: `luma_guest=${project.token}` },
      });
      expect(detail.statusCode).toBe(200);
      const body = detail.json<{
        productConfig: { size: string };
        photos: unknown[];
        status: string;
      }>();
      expect(body.status).toBe("draft");
      expect(body.productConfig.size).toBe("20x20");
      expect(body.photos).toEqual([]);

      const config = await test.app.inject({ method: "GET", url: "/v1/project-config" });
      expect(config.statusCode).toBe(200);
      expect(config.json<{ features: { smart_creation: boolean } }>().features.smart_creation).toBe(
        false,
      );
    } finally {
      await test.close();
    }
  });

  it("replays an idempotent create and rejects a changed payload", async () => {
    const test = await createTestApp();
    try {
      const key = `idem-${crypto.randomUUID()}`;
      const payload = {
        templateSlug: "custom-blank-classic",
        config: { size: "20x20", binding: "hardcover", cover: "photo-wrap", pageCount: 24 },
      };
      const first = await test.app.inject({
        method: "POST",
        url: "/v1/projects",
        headers: { "idempotency-key": key },
        payload,
      });
      const second = await test.app.inject({
        method: "POST",
        url: "/v1/projects",
        headers: { "idempotency-key": key },
        payload,
      });
      expect(first.statusCode).toBe(201);
      expect(second.statusCode).toBe(201);
      expect(second.json<{ id: string }>().id).toBe(first.json<{ id: string }>().id);

      const changed = await test.app.inject({
        method: "POST",
        url: "/v1/projects",
        headers: { "idempotency-key": key },
        payload: {
          ...payload,
          config: { ...payload.config, size: "a5" },
        },
      });
      expect(changed.statusCode).toBe(409);
    } finally {
      await test.close();
    }
  });

  it("blocks IDOR access between guests", async () => {
    const test = await createTestApp();
    try {
      const owner = await createGuestProject(test.app);
      const other = await createGuestProject(test.app);

      const read = await test.app.inject({
        method: "GET",
        url: `/v1/projects/${owner.id}`,
        headers: { cookie: `luma_guest=${other.token}` },
      });
      expect(read.statusCode).toBe(404);

      const upload = await test.app.inject({
        method: "POST",
        url: `/v1/projects/${owner.id}/uploads`,
        headers: {
          cookie: `luma_guest=${other.token}`,
          "idempotency-key": `upload-${crypto.randomUUID()}`,
        },
        payload: { filename: "x.jpg", mimeType: "image/jpeg", sizeBytes: 1024 },
      });
      expect(upload.statusCode).toBe(404);

      const [photo] = await test.database.db
        .insert(photos)
        .values({
          projectId: owner.id,
          originalBucket: "luma-originals",
          originalKey: `originals/${owner.id}/${crypto.randomUUID()}.jpg`,
          originalFilename: "private.jpg",
          originalSizeBytes: 1024,
          declaredMimeType: "image/jpeg",
          state: "ready",
        })
        .returning();
      if (!photo) throw new Error("Failed to insert photo");

      const remove = await test.app.inject({
        method: "DELETE",
        url: `/v1/photos/${photo.id}`,
        headers: { cookie: `luma_guest=${other.token}` },
      });
      expect(remove.statusCode).toBe(404);
    } finally {
      await test.close();
    }
  });

  it("does not expose guest projects to a different signed-in user", async () => {
    const test = await createTestApp();
    try {
      const guestProject = await createGuestProject(test.app);
      const user = await signInUser(test.database);
      const response = await test.app.inject({
        method: "GET",
        url: `/v1/projects/${guestProject.id}`,
        headers: { cookie: user.cookie },
      });
      expect(response.statusCode).toBe(404);

      const designer = await signInUser(test.database, { role: "designer" });
      const designerResponse = await test.app.inject({
        method: "GET",
        url: `/v1/projects/${guestProject.id}`,
        headers: { cookie: designer.cookie },
      });
      expect(designerResponse.statusCode).toBe(200);
    } finally {
      await test.close();
    }
  });

  it("claims a guest draft at sign-in so it appears in My projects", async () => {
    const test = await createTestApp();
    try {
      const guestProject = await createGuestProject(test.app);
      const user = await signInUser(test.database);
      const cookie = `${user.cookie}; luma_guest=${guestProject.token}`;

      const claim = await test.app.inject({
        method: "POST",
        url: "/v1/auth/guest/claim",
        headers: { cookie },
      });
      expect(claim.statusCode).toBe(200);
      expect(claim.json<{ claimed: boolean }>().claimed).toBe(true);

      const list = await test.app.inject({
        method: "GET",
        url: "/v1/projects",
        headers: { cookie: user.cookie },
      });
      expect(list.statusCode).toBe(200);
      expect(list.json<{ items: Array<{ id: string }> }>().items.map((item) => item.id)).toContain(
        guestProject.id,
      );

      const detail = await test.app.inject({
        method: "GET",
        url: `/v1/projects/${guestProject.id}`,
        headers: { cookie: user.cookie },
      });
      expect(detail.statusCode).toBe(200);
    } finally {
      await test.close();
    }
  });
});
