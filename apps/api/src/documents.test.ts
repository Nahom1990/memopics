import { createStarterDocument } from "@photobook/document";
import { describe, expect, it } from "vitest";

import { createTestApp, signInUser, type TestApp } from "./test-helpers";

function guestToken(response: { headers: Record<string, unknown> }): string {
  const header = response.headers["set-cookie"];
  const value = Array.isArray(header) ? header[0] : header;
  const match = typeof value === "string" ? /luma_guest=([^;]+)/.exec(value) : null;
  if (!match?.[1]) throw new Error("No guest cookie in response");
  return decodeURIComponent(match[1]);
}

async function createGuestProject(app: TestApp["app"]): Promise<{ id: string; cookie: string }> {
  const response = await app.inject({
    method: "POST",
    url: "/v1/projects",
    headers: { "idempotency-key": `doc-${crypto.randomUUID()}` },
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

function documentFor(projectId: string) {
  return createStarterDocument({
    projectId,
    title: "A saved book",
    config: { size: "20x20", binding: "hardcover", cover: "photo-wrap", pageCount: 24 },
    photos: [],
    now: "2026-12-04T00:00:00.000Z",
  });
}

describe("project document API", () => {
  it("creates, loads and revision-saves a document", async () => {
    const test = await createTestApp();
    try {
      const project = await createGuestProject(test.app);
      const missing = await test.app.inject({
        method: "GET",
        url: `/v1/projects/${project.id}/document`,
        headers: { cookie: project.cookie },
      });
      expect(missing.statusCode).toBe(404);

      const noHeader = await test.app.inject({
        method: "PUT",
        url: `/v1/projects/${project.id}/document`,
        headers: { cookie: project.cookie },
        payload: { document: documentFor(project.id) },
      });
      expect(noHeader.statusCode).toBe(400);

      const created = await test.app.inject({
        method: "PUT",
        url: `/v1/projects/${project.id}/document`,
        headers: { cookie: project.cookie, "if-match": "0" },
        payload: { document: documentFor(project.id) },
      });
      expect(created.statusCode).toBe(200);
      const first = created.json<{ revision: number; document: { revision: number } }>();
      expect(first.revision).toBe(1);
      expect(first.document.revision).toBe(1);

      const loaded = await test.app.inject({
        method: "GET",
        url: `/v1/projects/${project.id}/document`,
        headers: { cookie: project.cookie },
      });
      expect(loaded.statusCode).toBe(200);
      expect(loaded.headers.etag).toBe('"1"');
      expect(loaded.json<{ revision: number }>().revision).toBe(1);

      const updatedDoc = documentFor(project.id);
      updatedDoc.updatedAt = "2026-12-04T01:00:00.000Z";
      const updated = await test.app.inject({
        method: "PUT",
        url: `/v1/projects/${project.id}/document`,
        headers: { cookie: project.cookie, "if-match": "1" },
        payload: { document: updatedDoc },
      });
      expect(updated.statusCode).toBe(200);
      expect(updated.json<{ revision: number }>().revision).toBe(2);

      const versions = await test.app.inject({
        method: "GET",
        url: `/v1/projects/${project.id}/versions`,
        headers: { cookie: project.cookie },
      });
      expect(versions.statusCode).toBe(200);
      expect(versions.json<{ items: Array<{ revision: number }> }>().items[0]?.revision).toBe(1);
    } finally {
      await test.close();
    }
  });

  it("applies autosave patches and rejects stale patch bases", async () => {
    const test = await createTestApp();
    try {
      const project = await createGuestProject(test.app);
      const created = await test.app.inject({
        method: "PUT",
        url: `/v1/projects/${project.id}/document`,
        headers: { cookie: project.cookie, "if-match": "0" },
        payload: { document: documentFor(project.id) },
      });
      expect(created.statusCode).toBe(200);

      const patched = await test.app.inject({
        method: "PATCH",
        url: `/v1/projects/${project.id}/document`,
        headers: { cookie: project.cookie, "if-match": "1" },
        payload: {
          patches: [{ op: "replace", path: ["theme", "id"], value: "bold" }],
        },
      });
      expect(patched.statusCode).toBe(200);
      const body = patched.json<{
        revision: number;
        document: { projectId: string; theme: { id: string }; revision: number };
      }>();
      expect(body.revision).toBe(2);
      expect(body.document.projectId).toBe(project.id);
      expect(body.document.theme.id).toBe("bold");
      expect(body.document.revision).toBe(2);

      const stale = await test.app.inject({
        method: "PATCH",
        url: `/v1/projects/${project.id}/document`,
        headers: { cookie: project.cookie, "if-match": "1" },
        payload: {
          patches: [{ op: "replace", path: ["theme", "id"], value: "minimal" }],
        },
      });
      expect(stale.statusCode).toBe(409);
      expect(stale.json<{ currentRevision: number }>().currentRevision).toBe(2);

      const invalid = await test.app.inject({
        method: "PATCH",
        url: `/v1/projects/${project.id}/document`,
        headers: { cookie: project.cookie, "if-match": "2" },
        payload: {
          patches: [{ op: "replace", path: ["theme", "id"], value: 42 }],
        },
      });
      expect(invalid.statusCode).toBe(400);

      const missingProject = await createGuestProject(test.app);
      const missing = await test.app.inject({
        method: "PATCH",
        url: `/v1/projects/${missingProject.id}/document`,
        headers: { cookie: missingProject.cookie, "if-match": "0" },
        payload: {
          patches: [{ op: "replace", path: ["theme", "id"], value: "bold" }],
        },
      });
      expect(missing.statusCode).toBe(404);
    } finally {
      await test.close();
    }
  });

  it("returns the current document on a stale revision", async () => {
    const test = await createTestApp();
    try {
      const project = await createGuestProject(test.app);
      const created = await test.app.inject({
        method: "PUT",
        url: `/v1/projects/${project.id}/document`,
        headers: { cookie: project.cookie, "if-match": "0" },
        payload: { document: documentFor(project.id) },
      });
      expect(created.statusCode).toBe(200);

      const stale = await test.app.inject({
        method: "PUT",
        url: `/v1/projects/${project.id}/document`,
        headers: { cookie: project.cookie, "if-match": "0" },
        payload: { document: documentFor(project.id) },
      });
      expect(stale.statusCode).toBe(409);
      const body = stale.json<{
        currentRevision: number;
        document: { projectId: string; revision: number };
      }>();
      expect(body.currentRevision).toBe(1);
      expect(body.document.projectId).toBe(project.id);
      expect(body.document.revision).toBe(1);
    } finally {
      await test.close();
    }
  });

  it("lets staff lock, edit, inspect and restore without leaking actor emails to the customer", async () => {
    const test = await createTestApp();
    try {
      const customer = await signInUser(test.database, { role: "customer" });
      const designer = await signInUser(test.database, {
        role: "designer",
        email: "designer-review@luma.test",
      });
      const created = await test.app.inject({
        method: "POST",
        url: "/v1/projects",
        headers: {
          cookie: customer.cookie,
          "idempotency-key": crypto.randomUUID(),
          origin: "http://localhost:3000",
        },
        payload: {
          templateSlug: "custom-blank-classic",
          title: "Designer review",
          config: { size: "20x20", binding: "hardcover", cover: "photo-wrap", pageCount: 24 },
        },
      });
      expect(created.statusCode).toBe(201);
      const projectId = created.json<{ id: string }>().id;
      const headers = { cookie: customer.cookie, origin: "http://localhost:3000" };

      const saved = await test.app.inject({
        method: "PUT",
        url: `/v1/projects/${projectId}/document`,
        headers: { ...headers, "if-match": "0" },
        payload: { document: documentFor(projectId) },
      });
      expect(saved.statusCode).toBe(200);

      const customerCannotLock = await test.app.inject({
        method: "POST",
        url: `/v1/projects/${projectId}/staff-lock`,
        headers,
      });
      expect(customerCannotLock.statusCode).toBe(403);

      const locked = await test.app.inject({
        method: "POST",
        url: `/v1/projects/${projectId}/staff-lock`,
        headers: { cookie: designer.cookie, origin: "http://localhost:3000" },
      });
      expect(locked.statusCode).toBe(200);

      const customerEditBlocked = await test.app.inject({
        method: "PATCH",
        url: `/v1/projects/${projectId}/document`,
        headers: { ...headers, "if-match": "1" },
        payload: { patches: [{ op: "replace", path: ["theme", "id"], value: "bold" }] },
      });
      expect(customerEditBlocked.statusCode).toBe(423);

      const customerTitleBlocked = await test.app.inject({
        method: "PATCH",
        url: `/v1/projects/${projectId}`,
        headers: headers,
        payload: { title: "Changed by customer" },
      });
      expect(customerTitleBlocked.statusCode).toBe(423);

      const designerEdit = await test.app.inject({
        method: "PATCH",
        url: `/v1/projects/${projectId}/document`,
        headers: {
          cookie: designer.cookie,
          origin: "http://localhost:3000",
          "if-match": "1",
        },
        payload: { patches: [{ op: "replace", path: ["theme", "id"], value: "bold" }] },
      });
      expect(designerEdit.statusCode).toBe(200);
      expect(designerEdit.json().revision).toBe(2);

      const customerVersions = await test.app.inject({
        method: "GET",
        url: `/v1/projects/${projectId}/versions`,
        headers,
      });
      expect(customerVersions.statusCode).toBe(200);
      expect(customerVersions.json().items[0].actorEmail).toBeNull();
      expect(customerVersions.json().items[0].actorRole).toBeNull();

      const designerVersions = await test.app.inject({
        method: "GET",
        url: `/v1/projects/${projectId}/versions`,
        headers: { cookie: designer.cookie },
      });
      expect(designerVersions.statusCode).toBe(200);
      expect(designerVersions.json().items[0].actorEmail).toBe("designer-review@luma.test");

      const customerRestore = await test.app.inject({
        method: "POST",
        url: `/v1/projects/${projectId}/restore`,
        headers,
        payload: { revision: 1 },
      });
      expect(customerRestore.statusCode).toBe(403);

      const restored = await test.app.inject({
        method: "POST",
        url: `/v1/projects/${projectId}/restore`,
        headers: { cookie: designer.cookie, origin: "http://localhost:3000" },
        payload: { revision: 1 },
      });
      expect(restored.statusCode).toBe(200);
      expect(restored.json().revision).toBe(3);

      const unlocked = await test.app.inject({
        method: "DELETE",
        url: `/v1/projects/${projectId}/staff-lock`,
        headers: { cookie: designer.cookie, origin: "http://localhost:3000" },
      });
      expect(unlocked.statusCode).toBe(200);

      const customerCanEdit = await test.app.inject({
        method: "PATCH",
        url: `/v1/projects/${projectId}/document`,
        headers: { ...headers, "if-match": "3" },
        payload: { patches: [{ op: "replace", path: ["theme", "id"], value: "minimal" }] },
      });
      expect(customerCanEdit.statusCode).toBe(200);
    } finally {
      await test.close();
    }
  });

  it("validates the document and enforces project ownership", async () => {
    const test = await createTestApp();
    try {
      const owner = await createGuestProject(test.app);
      const other = await createGuestProject(test.app);
      const foreign = documentFor(other.id);

      const rejected = await test.app.inject({
        method: "PUT",
        url: `/v1/projects/${owner.id}/document`,
        headers: { cookie: owner.cookie, "if-match": "0" },
        payload: { document: foreign },
      });
      expect(rejected.statusCode).toBe(400);

      const denied = await test.app.inject({
        method: "GET",
        url: `/v1/projects/${owner.id}/document`,
        headers: { cookie: other.cookie },
      });
      expect(denied.statusCode).toBe(404);

      const invalid = await test.app.inject({
        method: "PUT",
        url: `/v1/projects/${owner.id}/document`,
        headers: { cookie: owner.cookie, "if-match": "0" },
        payload: { document: { projectId: owner.id, revision: 0 } },
      });
      expect(invalid.statusCode).toBe(400);
    } finally {
      await test.close();
    }
  });
});
