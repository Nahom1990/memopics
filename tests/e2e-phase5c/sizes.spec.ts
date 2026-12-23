import { randomBytes } from "node:crypto";

import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";

import { generateTotpCode } from "../../packages/auth/src/two-factor";
import {
  createProjectWithPhotos,
  dismissTour,
  gradientPhoto,
  readSnapshot,
  waitForSaved,
} from "../e2e-phase5/helpers";

const databaseURL = process.env.DATABASE_URL ?? "postgresql://luma:luma_dev@localhost:5432/luma";
const apiURL = process.env.PLAYWRIGHT_API_URL ?? "http://localhost:4000";
const stamp = Date.now();
const adminEmail = `phase5c-admin-${stamp}@luma.test`;
const adminSession = randomBytes(32).toString("base64url");
let client: Client;
let adminUserId: string;
let starterTemplateId: string;

async function createStarterProject(page: Page): Promise<string> {
  await page.addInitScript(() => {
    const hide = () => {
      if (globalThis.document.getElementById("phase5c-hide-dev-overlay")) return;
      const style = globalThis.document.createElement("style");
      style.id = "phase5c-hide-dev-overlay";
      style.textContent = "nextjs-portal{display:none !important}";
      globalThis.document.head.appendChild(style);
    };
    if (globalThis.document.head) hide();
    else globalThis.document.addEventListener("DOMContentLoaded", hide, { once: true });
  });
  await page.goto("/start?template=wanderlight-travel");
  await page.getByRole("button", { name: "Continue to photos" }).click({ timeout: 30_000 });
  await page.waitForURL(/\/projects\/[^/]+\/upload/, { timeout: 30_000 });
  const projectId = page.url().match(/\/projects\/([^/]+)\/upload/)?.[1];
  if (!projectId) throw new Error("Project id missing from upload URL");
  await page.locator('input[type="file"][multiple]').setInputFiles([
    {
      name: "phase5c-cover.jpg",
      mimeType: "image/jpeg",
      buffer: await gradientPhoto(3),
    },
  ]);
  await expect(page.getByText("1 of 20 added").first()).toBeVisible({ timeout: 90_000 });
  await page.goto(`/projects/${projectId}/editor`);
  await expect(page.locator("[data-editor]")).toBeVisible({ timeout: 30_000 });
  await dismissTour(page);
  await waitForSaved(page, projectId);
  return projectId;
}

async function waitForSnapshot(
  page: Page,
  projectId: string,
  predicate: (snapshot: NonNullable<Awaited<ReturnType<typeof readSnapshot>>>) => boolean,
  previousRevision = 0,
): Promise<NonNullable<Awaited<ReturnType<typeof readSnapshot>>>> {
  await expect
    .poll(
      async () => {
        const snapshot = await readSnapshot(page, projectId);
        return Boolean(
          snapshot &&
          !snapshot.pending &&
          snapshot.revision >= previousRevision &&
          predicate(snapshot),
        );
      },
      { timeout: 40_000 },
    )
    .toBe(true);
  const snapshot = await readSnapshot(page, projectId);
  if (!snapshot) throw new Error("No editor snapshot");
  return snapshot;
}

test.beforeAll(async () => {
  client = new Client({ connectionString: databaseURL });
  await client.connect();
  const admin = await client.query<{ id: string }>(
    `INSERT INTO users (email, role, email_verified) VALUES ($1, 'admin', now()) RETURNING id`,
    [adminEmail],
  );
  adminUserId = admin.rows[0]!.id;
  await client.query(
    `INSERT INTO sessions (session_token, user_id, expires, last_seen_at, created_at)
     VALUES ($1, $2, now() + interval '1 hour', now(), now())`,
    [adminSession, adminUserId],
  );
  const starter = await client.query<{ id: string }>(
    `SELECT id FROM templates WHERE slug = 'wanderlight-travel' LIMIT 1`,
  );
  starterTemplateId = starter.rows[0]?.id ?? "";
  if (!starterTemplateId) throw new Error("Seeded starter template missing");
});

test.afterAll(async () => {
  if (!client) return;
  await client.query(`DELETE FROM project_activity WHERE actor_user_id = $1`, [adminUserId]);
  await client.query(`DELETE FROM users WHERE id = $1`, [adminUserId]);
  await client.end();
});

test("admin reviews starter variants, matrix, compare and the offer setting", async ({
  context,
  page,
}) => {
  await context.addCookies([
    {
      name: "authjs.session-token",
      value: adminSession,
      domain: "localhost",
      path: "/",
    },
  ]);
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin\/2fa\/setup$/, { timeout: 30_000 });
  const key = page.locator("code");
  await expect(key).not.toHaveText("Preparing…", { timeout: 30_000 });
  const secret = (await key.innerText()).trim();
  const untilNextWindow = 30_000 - (Date.now() % 30_000);
  if (untilNextWindow < 5_000) await page.waitForTimeout(untilNextWindow + 100);
  await page.getByLabel("Six-digit code").fill(generateTotpCode(secret));
  await page.getByRole("button", { name: "Verify and enable" }).click();
  await expect(page.getByRole("heading", { name: "Save your recovery codes" })).toBeVisible({
    timeout: 10_000,
  });
  await page.getByRole("link", { name: "Continue to admin" }).click();
  await expect(page).toHaveURL(/\/admin$/);

  await page.goto(`/admin/templates/${starterTemplateId}/editor`);
  await expect(page.getByLabel("Active template size")).toHaveValue("20x20");
  const offer = page.getByLabel(/Offer auto-adapted sizes/);
  await expect(offer).not.toBeChecked();

  await page.getByLabel("Active template size").selectOption("a5-landscape");
  await expect(page.getByText(/Editing a5-landscape variant · reviewed/)).toBeVisible();
  await page.screenshot({ path: "docs/screenshots/phase-5c/admin-variants-1280.png" });
  await page.getByLabel("Active template size").selectOption("a5");
  await page.getByRole("button", { name: "Mark reviewed", exact: true }).click();
  await expect(page.getByText("Editing a5 variant · reviewed")).toBeVisible({ timeout: 30_000 });

  await page.getByRole("button", { name: "Lock page", exact: true }).click();
  await expect(page.getByRole("button", { name: "Unlock page", exact: true })).toBeVisible({
    timeout: 30_000,
  });
  await page.getByRole("button", { name: "Unlock page", exact: true }).click();
  await expect(page.getByRole("button", { name: "Lock page", exact: true })).toBeVisible({
    timeout: 30_000,
  });

  await page.getByRole("button", { name: "Size matrix", exact: true }).click();
  const matrix = page.getByRole("dialog", { name: "Size variant matrix" });
  await expect(matrix).toBeVisible();
  await expect(matrix.getByRole("button", { name: "Generate all sizes" })).toBeVisible();
  await page.screenshot({ path: "docs/screenshots/phase-5c/admin-variant-matrix-1280.png" });
  await page.keyboard.press("Escape");
  await expect(matrix).toBeHidden();

  await page.getByRole("button", { name: "Compare with base", exact: true }).click();
  const compare = page.getByRole("dialog", { name: /Compare with base/ });
  await expect(compare).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(compare).toBeHidden();

  await offer.check();
  await expect(offer).toBeChecked();
  await expect(page.getByText("Auto-adapted sizes will be offered to customers.")).toBeVisible({
    timeout: 30_000,
  });
  await offer.uncheck();
  await expect(offer).not.toBeChecked();
  await expect(
    page.getByText("Only reviewed and custom sizes are offered to customers."),
  ).toBeVisible({
    timeout: 30_000,
  });

  await page.setViewportSize({ width: 768, height: 1024 });
  await page.screenshot({ path: "docs/screenshots/phase-5c/admin-variants-768.png" });
});

test("customer changes a starter size with offline guard, undo, redo, refresh and conflict", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const projectId = await createStarterProject(page);
  const initial = await waitForSaved(page, projectId);
  expect(initial.document.product.size).toBe("20x20");
  expect(initial.document.product.pageCount).toBe(20);
  expect(initial.document.spreads.length).toBe(10);

  await page.getByRole("button", { name: "Change book size" }).click();
  const dialog = page.getByRole("dialog", { name: "Change book size" });
  await expect(dialog).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const candidate = document.querySelector('[role="dialog"]');
        if (!candidate) return false;
        const rect = candidate.getBoundingClientRect();
        const top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + 16);
        return Boolean(top && candidate.contains(top));
      }),
    )
    .toBe(true);
  await dialog.getByRole("radio", { name: /A5 landscape/ }).check();
  await expect(dialog.getByText(/Template variant/)).toBeVisible({ timeout: 30_000 });
  await expect(dialog.getByRole("heading", { name: "Photo DPI preview" })).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "Cover wrap, spine and fit" })).toBeVisible();
  await page.screenshot({ path: "docs/screenshots/phase-5c/size-change-preview-1280.png" });

  await page.context().setOffline(true);
  await dialog.getByRole("button", { name: "Apply size change" }).click();
  await expect(dialog.getByRole("alert")).toContainText(/offline/i);
  await page.context().setOffline(false);

  await dialog.getByRole("button", { name: "Apply size change" }).click();
  await expect(dialog).toBeHidden({ timeout: 45_000 });
  const notice = page.getByRole("status").filter({ hasText: /Size changed from/ });
  await expect(notice).toBeVisible();
  await page.screenshot({ path: "docs/screenshots/phase-5c/size-change-applied-1280.png" });
  const changed = await waitForSnapshot(
    page,
    projectId,
    (snapshot) => snapshot.document.product.size === "a5-landscape",
    initial.revision + 1,
  );
  expect(changed.document.product.pageCount).toBe(20);

  await page.getByRole("button", { name: /^Undo/ }).click();
  const undone = await waitForSnapshot(
    page,
    projectId,
    (snapshot) => snapshot.document.product.size === "20x20",
    changed.revision + 1,
  );
  await page.getByRole("button", { name: /^Redo/ }).click();
  const redone = await waitForSnapshot(
    page,
    projectId,
    (snapshot) => snapshot.document.product.size === "a5-landscape",
    undone.revision + 1,
  );
  await page.reload();
  await expect(page.locator("[data-editor]")).toBeVisible({ timeout: 30_000 });
  await dismissTour(page);
  await expect(page.getByRole("button", { name: "Change book size" })).toContainText("A5");
  const refreshed = await waitForSaved(page, projectId);
  expect(refreshed.document.product.size).toBe("a5-landscape");
  expect(refreshed.revision).toBeGreaterThanOrEqual(redone.revision);

  await page.setViewportSize({ width: 768, height: 1024 });
  await page.getByRole("button", { name: "Change book size" }).click();
  await expect(page.getByRole("dialog", { name: "Change book size" })).toBeVisible();
  await page.screenshot({ path: "docs/screenshots/phase-5c/size-change-tablet-768.png" });
  await page.getByRole("button", { name: "Cancel", exact: true }).click();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("tab", { name: "More" }).click();
  await page.getByRole("button", { name: /^Book size:/ }).click();
  const phoneDialog = page.getByRole("dialog", { name: "Change book size" });
  await expect(phoneDialog).toBeVisible();
  await page.screenshot({ path: "docs/screenshots/phase-5c/size-change-phone-390.png" });

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("button", { name: "Change book size" }).click();
  const conflictDialog = page.getByRole("dialog", { name: "Change book size" });
  await conflictDialog.getByRole("radio", { name: /20 × 20 cm/ }).check();
  await expect(conflictDialog.getByText(/Template variant/)).toBeVisible({ timeout: 30_000 });
  await page.evaluate(
    async ({ projectId, apiURL }) => {
      const headers = { accept: "application/json", "content-type": "application/json" };
      const current = await fetch(`${apiURL}/v1/projects/${projectId}/document`, {
        credentials: "include",
        headers,
      }).then((response) => response.json() as Promise<{ document: unknown; revision: number }>);
      const saved = await fetch(`${apiURL}/v1/projects/${projectId}/document`, {
        method: "PUT",
        credentials: "include",
        headers: { ...headers, "if-match": String(current.revision) },
        body: JSON.stringify({ document: current.document }),
      });
      if (!saved.ok) throw new Error(`External revision bump failed: ${saved.status}`);
    },
    { projectId, apiURL },
  );
  await conflictDialog.getByRole("button", { name: "Apply size change" }).click();
  await expect(conflictDialog.getByRole("alert")).toContainText(
    /changed in another tab or device/i,
  );
  await page.screenshot({ path: "docs/screenshots/phase-5c/size-change-conflict-1280.png" });
});

test("large custom books use the worker adaptation path and persist the new size", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.addInitScript(() => {
    const OriginalWorker = globalThis.Worker;
    (globalThis as unknown as { __sizeChangeWorkers?: number }).__sizeChangeWorkers = 0;
    class CountingWorker extends OriginalWorker {
      constructor(...args: ConstructorParameters<typeof Worker>) {
        super(...args);
        const state = globalThis as unknown as { __sizeChangeWorkers?: number };
        state.__sizeChangeWorkers = (state.__sizeChangeWorkers ?? 0) + 1;
      }
    }
    globalThis.Worker = CountingWorker;
  });
  const projectId = await createProjectWithPhotos(page, 1, { pageCount: 60 });
  const initial = await waitForSaved(page, projectId);
  expect(initial.document.spreads.length).toBeGreaterThanOrEqual(20);

  await page.getByRole("button", { name: "Change book size" }).click();
  const dialog = page.getByRole("dialog", { name: "Change book size" });
  const target = dialog.getByRole("radio", { name: /A5 portrait/ });
  await expect(target).toBeEnabled({ timeout: 30_000 });
  await target.check();
  await expect(dialog.getByText(/Geometric adaptation/)).toBeVisible({ timeout: 45_000 });
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            (globalThis as unknown as { __sizeChangeWorkers?: number }).__sizeChangeWorkers ?? 0,
        ),
      { timeout: 30_000 },
    )
    .toBeGreaterThan(0);
  const targetSize = "a5";
  await page.screenshot({ path: "docs/screenshots/phase-5c/size-change-worker-1280.png" });
  await dialog.getByRole("button", { name: "Apply size change" }).click();
  await expect(dialog).toBeHidden({ timeout: 60_000 });
  const changed = await waitForSnapshot(
    page,
    projectId,
    (snapshot) => snapshot.document.product.size === targetSize,
    initial.revision + 1,
  );
  expect(changed.document.spreads.length).toBe(initial.document.spreads.length);
  await page.reload();
  await expect(page.locator("[data-editor]")).toBeVisible({ timeout: 30_000 });
  await dismissTour(page);
  const refreshed = await waitForSaved(page, projectId);
  expect(refreshed.document.product.size).toBe(targetSize);
});
