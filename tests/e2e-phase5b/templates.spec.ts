import { randomBytes } from "node:crypto";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { Client } from "pg";

import { generateTotpCode } from "../../packages/auth/src/two-factor";

const databaseURL = process.env.DATABASE_URL ?? "postgresql://luma:luma_dev@localhost:5432/luma";
const stamp = Date.now();
const email = `phase5b-templates-${stamp}@luma.test`;
const slug = `phase5b-e2e-template-${stamp}`;
const name = `Phase 5B template ${stamp}`;
const sessionToken = randomBytes(32).toString("base64url");
let client: Client;
let userId: string;

async function expectDialogAboveEditor(dialog: Locator) {
  await expect(dialog).toBeVisible();
  const layers = await dialog.evaluate((element) => {
    const editor = globalThis.document.querySelector("[data-editor]");
    return {
      dialog: Number(globalThis.getComputedStyle(element).zIndex),
      editor: editor ? Number(globalThis.getComputedStyle(editor).zIndex) : 0,
    };
  });
  expect(layers.dialog).toBeGreaterThan(layers.editor);
}

async function expectNoSeriousAxe(page: Page) {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const results = await new AxeBuilder({ page }).analyze();
      const serious = results.violations.filter(
        (violation) => violation.impact === "serious" || violation.impact === "critical",
      );
      expect(serious, JSON.stringify(serious, null, 2)).toEqual([]);
      return;
    } catch (error) {
      lastError = error;
      await page.waitForTimeout(1_000);
    }
  }
  throw lastError;
}

test.beforeAll(async () => {
  client = new Client({ connectionString: databaseURL });
  await client.connect();
  const result = await client.query<{ id: string }>(
    `INSERT INTO users (email, role, email_verified) VALUES ($1, 'admin', now()) RETURNING id`,
    [email],
  );
  userId = result.rows[0]!.id;
  await client.query(
    `INSERT INTO sessions (session_token, user_id, expires, last_seen_at, created_at)
     VALUES ($1, $2, now() + interval '1 hour', now(), now())`,
    [sessionToken, userId],
  );
});

test.afterAll(async () => {
  if (!client) return;
  await client.query(`DELETE FROM templates WHERE slug = $1`, [slug]);
  await client.query(`DELETE FROM users WHERE id = $1`, [userId]);
  await client.end();
});

test("authors, publishes and previews a template end to end", async ({ context, page }) => {
  await context.addCookies([
    {
      name: "authjs.session-token",
      value: sessionToken,
      domain: "localhost",
      path: "/",
    },
  ]);

  await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin\/2fa\/setup$/);
  const key = page.locator("code");
  await expect(key).not.toHaveText("Preparing…");
  const secret = (await key.innerText()).trim();
  const untilNextWindow = 30_000 - (Date.now() % 30_000);
  if (untilNextWindow < 5_000) {
    await page.waitForTimeout(untilNextWindow + 100);
  }
  await page.getByLabel("Six-digit code").fill(generateTotpCode(secret));
  await page.getByRole("button", { name: "Verify and enable" }).click();
  await expect(page.getByRole("heading", { name: "Save your recovery codes" })).toBeVisible({
    timeout: 10_000,
  });
  await page.getByRole("link", { name: "Continue to admin" }).click();
  await expect(page).toHaveURL(/\/admin$/);

  // Round 4: the spine constants live in admin print settings.
  await page.goto("/admin/settings/print");
  await expect(page.getByRole("heading", { name: "Cover spine constants" })).toBeVisible();
  await page.getByLabel("Hardcover spine width (mm)").fill("10");
  await page.getByLabel("Perfect-bound / lay-flat spine width (mm)").fill("10");
  await page.getByLabel("Minimum spine-text width (mm)").fill("6");
  await page.getByRole("button", { name: "Save print settings" }).click();
  await expect(page.getByText("Print settings saved.")).toBeVisible();

  await page.goto("/admin/templates");
  await expect(page.getByRole("heading", { name: "Templates", level: 1 })).toBeVisible();
  await expectNoSeriousAxe(page);
  await page.screenshot({ path: "docs/screenshots/phase-5b/templates-1280.png", fullPage: true });
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.screenshot({ path: "docs/screenshots/phase-5b/templates-768.png", fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });

  await page.getByText("Create a template draft").click();
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Slug (optional)").fill(slug);
  await page.getByLabel("Price from (ETB minor units)").fill("189900");
  await page.getByRole("button", { name: "Create draft and open editor" }).click();

  await expect(page).toHaveURL(new RegExp(`/admin/templates/[^/]+/editor$`));
  const templateId = new URL(page.url()).pathname.split("/")[3]!;
  await expect(page.getByText("Slot tools", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Publish" })).toBeVisible();

  // Round 4: template mode uses the shared document history. Add a shape,
  // undo it with the button and keyboard, redo it, then open History.
  const undo = page.getByRole("button", { name: /^Undo/ });
  const redo = page.getByRole("button", { name: /^Redo/ });
  await expect(undo).toBeDisabled();
  await page.getByRole("button", { name: "Add rectangle", exact: true }).click();
  await expect(undo).toBeEnabled();
  await undo.click();
  await expect(redo).toBeEnabled();
  await page.keyboard.press("Control+Shift+z");
  await expect(redo).toBeDisabled();
  await undo.click();
  await expect(undo).toBeDisabled();
  await page.keyboard.press("Control+y");
  await page.getByRole("button", { name: "History", exact: true }).click();
  const history = page.getByRole("dialog", { name: "Version history" });
  await expect(history).toBeVisible();
  await expect(history.getByRole("button", { name: /Add element/ })).toBeVisible();
  await page.keyboard.press("Escape");
  // Leave the template clean for pre-flight.
  await undo.click();
  await expect(undo).toBeDisabled();

  await page.screenshot({ path: "docs/screenshots/phase-5b/template-editor-1280.png" });

  await page.setViewportSize({ width: 768, height: 1024 });
  await page.screenshot({ path: "docs/screenshots/phase-5b/template-editor-768.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByText("Template editing needs a larger canvas.")).toBeVisible();
  await page.screenshot({
    path: "docs/screenshots/phase-5b/template-editor-390.png",
    fullPage: true,
  });

  await page.setViewportSize({ width: 1280, height: 900 });

  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: /Draft v\d+ saved/ })).toBeVisible();

  const toolDialogs: Array<[string, string]> = [
    ["Tool help", "Template editor tools"],
    ["Theme settings", "Theme settings"],
    ["Saved layouts", "Saved spread layouts"],
    ["Test photos", "Preview with test photos"],
    ["Preflight", "Template preflight"],
    ["Versions", "Versions"],
  ];
  for (const [button, dialogName] of toolDialogs) {
    await page.getByRole("button", { name: button, exact: true }).click();
    const dialog = page.getByRole("dialog", { name: dialogName });
    await expectDialogAboveEditor(dialog);
    await dialog
      .getByRole("button", { name: /^(Close|Cancel)$/ })
      .first()
      .click();
    await expect(dialog).toBeHidden();
  }

  await page.getByRole("button", { name: "Publish", exact: true }).click();
  const publishDialog = page.getByRole("dialog", { name: "Publish this template" });
  await expectDialogAboveEditor(publishDialog);
  const publishButton = publishDialog.getByRole("button", { name: "Publish immutable version" });
  const acknowledge = publishDialog.getByLabel(/I have reviewed the warnings/);
  if (await acknowledge.isVisible().catch(() => false)) {
    await expect(publishButton).toBeDisabled();
    await acknowledge.check();
  }
  await expect(publishButton).toBeEnabled();
  await publishButton.click();
  await expect(page.getByRole("status").filter({ hasText: "Published v1" }).last()).toBeVisible({
    timeout: 30_000,
  });

  await page.goto(`/admin/templates/${templateId}`);
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
  await expectNoSeriousAxe(page);
  await page.screenshot({
    path: "docs/screenshots/phase-5b/template-detail-1280.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.screenshot({
    path: "docs/screenshots/phase-5b/template-detail-768.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 1280, height: 900 });

  await page.goto("/admin/assets");
  await expect(page.getByRole("heading", { name: "Asset library", level: 1 })).toBeVisible();
  await expectNoSeriousAxe(page);
  await page.screenshot({ path: "docs/screenshots/phase-5b/assets-1280.png", fullPage: true });
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.screenshot({ path: "docs/screenshots/phase-5b/assets-768.png", fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });

  await page.goto("/admin/catalog");
  await expect(
    page.getByRole("heading", { name: "Catalog groups and series", level: 1 }),
  ).toBeVisible();
  await expectNoSeriousAxe(page);
  await page.screenshot({ path: "docs/screenshots/phase-5b/catalog-1280.png", fullPage: true });
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.screenshot({ path: "docs/screenshots/phase-5b/catalog-768.png", fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });

  await page.goto(`/templates/${slug}`);
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
  await expectNoSeriousAxe(page);
  await page.screenshot({
    path: "docs/screenshots/phase-5b/template-storefront-1280.png",
    fullPage: true,
  });

  await page.setViewportSize({ width: 768, height: 1024 });
  await page.screenshot({
    path: "docs/screenshots/phase-5b/template-storefront-768.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: "docs/screenshots/phase-5b/template-storefront-390.png",
    fullPage: true,
  });

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole("button", { name: /Flip through published v/ }).click();
  await expect(page.getByRole("dialog", { name: /Preview of/ })).toBeVisible();
  await expectNoSeriousAxe(page);
  await page.screenshot({
    path: "docs/screenshots/phase-5b/template-preview-1280.png",
  });
  await page.getByRole("button", { name: "Close preview" }).click();
});
