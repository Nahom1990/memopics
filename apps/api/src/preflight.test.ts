import { createStarterDocument } from "@photobook/document";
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
    headers: { "idempotency-key": `preflight-${crypto.randomUUID()}` },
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
    title: "Preflight book",
    config: { size: "20x20", binding: "hardcover", cover: "photo-wrap", pageCount: 24 },
    photos: Array.from({ length: 12 }, (_, index) => ({
      id: `photo-${index}`,
      width: 2400,
      height: 1600,
    })),
    now: "2026-12-05T00:00:00.000Z",
  });
}

describe("preflight API", () => {
  it("requires project access", async () => {
    const test = await createTestApp();
    try {
      const project = await projectFor(test.app);
      const response = await test.app.inject({
        method: "POST",
        url: `/v1/projects/${project.id}/preflight`,
        payload: { document: documentFor(project.id) },
      });
      expect(response.statusCode).toBe(404);
    } finally {
      await test.close();
    }
  });

  it("checks an unsaved document and reports the order gate", async () => {
    const test = await createTestApp();
    try {
      const project = await projectFor(test.app);
      const document = documentFor(project.id);
      const frame = document.cover.elements.find((element) => element.type === "photo-frame");
      if (frame?.type === "photo-frame") frame.photoId = null;
      const response = await test.app.inject({
        method: "POST",
        url: `/v1/projects/${project.id}/preflight`,
        headers: { cookie: project.cookie },
        payload: { document },
      });
      expect(response.statusCode).toBe(200);
      const body = response.json<{
        summary: { critical: number; total: number };
        issues: Array<{ code: string; severity: string }>;
        gate: { allowed: boolean; requiresConfirmation: boolean; blockers: string[] };
      }>();
      expect(body.summary.critical).toBeGreaterThan(0);
      expect(body.issues.some((issue) => issue.code === "empty-photo-frame")).toBe(true);
      expect(body.gate.allowed).toBe(false);
      expect(body.gate.blockers.length).toBeGreaterThan(0);
    } finally {
      await test.close();
    }
  });

  it("checks the saved document when no body document is supplied", async () => {
    const test = await createTestApp();
    try {
      const project = await projectFor(test.app);
      const saved = await test.app.inject({
        method: "PUT",
        url: `/v1/projects/${project.id}/document`,
        headers: { cookie: project.cookie, "if-match": "0" },
        payload: { document: documentFor(project.id) },
      });
      expect(saved.statusCode).toBe(200);
      const response = await test.app.inject({
        method: "POST",
        url: `/v1/projects/${project.id}/preflight`,
        headers: { cookie: project.cookie },
        payload: {},
      });
      expect(response.statusCode).toBe(200);
      expect(response.json<{ summary: { total: number } }>().summary.total).toBeGreaterThanOrEqual(
        0,
      );
    } finally {
      await test.close();
    }
  });

  it("returns 404 when nothing is saved and no document is posted", async () => {
    const test = await createTestApp();
    try {
      const project = await projectFor(test.app);
      const response = await test.app.inject({
        method: "POST",
        url: `/v1/projects/${project.id}/preflight`,
        headers: { cookie: project.cookie },
        payload: {},
      });
      expect(response.statusCode).toBe(404);
    } finally {
      await test.close();
    }
  });

  it("rejects a document that belongs to another project", async () => {
    const test = await createTestApp();
    try {
      const project = await projectFor(test.app);
      const other = await projectFor(test.app);
      const response = await test.app.inject({
        method: "POST",
        url: `/v1/projects/${project.id}/preflight`,
        headers: { cookie: project.cookie },
        payload: { document: documentFor(other.id) },
      });
      expect(response.statusCode).toBe(400);
    } finally {
      await test.close();
    }
  });

  it("clamps out-of-range adjustments on save", async () => {
    const test = await createTestApp();
    try {
      const project = await projectFor(test.app);
      const document = documentFor(project.id);
      const frame = document.cover.elements.find((element) => element.type === "photo-frame");
      if (frame?.type === "photo-frame") {
        frame.adjustments = { ...frame.adjustments, brightness: 9, vignette: -4 };
        frame.crop = { ...frame.crop, zoom: 0.2, straighten: 90 };
      }
      const saved = await test.app.inject({
        method: "PUT",
        url: `/v1/projects/${project.id}/document`,
        headers: { cookie: project.cookie, "if-match": "0" },
        payload: { document },
      });
      expect(saved.statusCode).toBe(200);
      const stored = saved.json<{
        document: {
          cover: {
            elements: Array<{
              type: string;
              adjustments?: { brightness: number; vignette: number };
              crop?: { zoom: number; straighten: number };
            }>;
          };
        };
      }>();
      const storedFrame = stored.document.cover.elements.find(
        (element) => element.type === "photo-frame",
      );
      expect(storedFrame?.adjustments?.brightness).toBe(1);
      expect(storedFrame?.adjustments?.vignette).toBe(0);
      expect(storedFrame?.crop?.zoom).toBe(1);
      expect(storedFrame?.crop?.straighten).toBe(15);
    } finally {
      await test.close();
    }
  });
});
