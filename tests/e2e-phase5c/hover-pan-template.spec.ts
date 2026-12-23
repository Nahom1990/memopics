import { randomBytes } from "node:crypto";

import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";
import sharp from "sharp";

import { generateTotpCode } from "../../packages/auth/src/two-factor";
import { expectNoSeriousAxeViolations } from "../e2e-phase5/helpers";

const databaseURL = process.env.DATABASE_URL ?? "postgresql://luma:luma_dev@localhost:5432/luma";
const stamp = Date.now();
const email = `phase5c-hover-pan-template-${stamp}@luma.test`;
const templateName = `Phase 5C pan template ${stamp}`;
const templateSlug = `phase5c-pan-template-${stamp}`;
const sampleName = `phase5c-pan-sample-${stamp}`;
const sessionToken = randomBytes(32).toString("base64url");

let client: Client;
let userId: string;

async function readTrimRect(page: Page) {
  return page.locator("[data-trim-rect]").evaluate((element) => {
    return JSON.parse(element.getAttribute("data-trim-rect") ?? "{}") as {
      x: number;
      y: number;
      w: number;
      h: number;
    };
  });
}

async function signIn(page: Page, cookieValue: string) {
  const apiURL = process.env.PLAYWRIGHT_API_URL ?? "http://localhost:4000";
  await expect
    .poll(async () => (await fetch(`${apiURL}/health`)).ok, { timeout: 30_000 })
    .toBe(true);
  await page.context().addCookies([
    {
      name: "authjs.session-token",
      value: cookieValue,
      domain: "localhost",
      path: "/",
    },
  ]);
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin\/2fa\/setup$/);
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
}

async function sampleBuffer() {
  const cells = Array.from({ length: 24 }, (_, index) => {
    const x = (index % 8) * 225;
    const y = Math.floor(index / 8) * 225;
    return `<rect x="${x}" y="${y}" width="224" height="224" fill="${
      (index + Math.floor(index / 8)) % 2 === 0 ? "#b85c38" : "#264653"
    }"/>`;
  }).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1800" height="1800">${cells}<circle cx="900" cy="900" r="260" fill="#e9c46a"/><path d="M350 1350 L900 450 L1450 1350 Z" fill="#f4a261" opacity="0.72"/></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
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
  await client.query(`DELETE FROM templates WHERE slug = $1`, [templateSlug]);
  await client.query(`DELETE FROM template_assets WHERE name LIKE $1`, [`${sampleName}%`]);
  await client.query(`DELETE FROM users WHERE id = $1`, [userId]);
  await client.end();
});

test("template sample preview and pan shortcuts reuse the shared editor tools", async ({
  page,
}) => {
  test.setTimeout(300_000);
  await signIn(page, sessionToken);

  await page.goto("/admin/templates");
  await page.getByText("Create a template draft").click();
  const createForm = page
    .locator("form")
    .filter({ has: page.getByRole("button", { name: "Create draft and open editor" }) });
  await createForm.locator('select[name="seriesId"]').selectOption({
    label: "World Heritage (world-heritage)",
  });
  await page.getByLabel("Name", { exact: true }).fill(templateName);
  await page.getByLabel("Slug (optional)").fill(templateSlug);
  await page.getByLabel("Price from (ETB minor units)").fill("189900");
  await page.getByRole("button", { name: "Create draft and open editor" }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/templates/[^/]+/editor$`), {
    timeout: 30_000,
  });

  await page.getByRole("tab", { name: "Images" }).click();
  await expect(page.getByRole("heading", { name: "Sample photos" })).toBeVisible();
  await page.locator("#template-panel-images input[type=file]").setInputFiles({
    name: `${sampleName}.png`,
    mimeType: "image/png",
    buffer: await sampleBuffer(),
  });
  await expect(page.getByRole("dialog", { name: "Upload template sample photos" })).toBeVisible();
  await page.getByLabel("Shared licence").selectOption("CC0 1.0");
  await page.getByLabel("Tags (comma separated)").fill(`phase5c,pan-${stamp}`);
  await page.getByLabel(/Cleared for public\/customer use/).check();
  await page.getByRole("button", { name: "Start upload" }).click();
  await expect(page.getByText("1/1 ready")).toBeVisible({ timeout: 120_000 });
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByPlaceholder("Search samples").fill(String(stamp));

  const displayName = sampleName.replaceAll("-", " ");
  const panel = page.locator("#template-panel-images");
  const trigger = panel.locator("[data-photo-preview-trigger]").first();
  await expect(trigger).toContainText(displayName);
  await trigger.hover();
  const preview = page.locator("#photo-hover-preview-card");
  await expect(preview).toBeVisible({ timeout: 4_000 });
  await expect(preview).toContainText(`${sampleName}.png`);
  await expect(preview).toContainText(/Outstanding|Good|Fair|Low/);
  await expect(preview).toContainText(/1800 × 1800 px/);
  await expect(preview).not.toContainText(/gps|latitude|longitude/i);
  const panelBox = await panel.boundingBox();
  const cardBox = await preview.boundingBox();
  expect(panelBox && cardBox).toBeTruthy();
  if (panelBox && cardBox) {
    expect(cardBox.x).toBeGreaterThanOrEqual(panelBox.x + panelBox.width - 0.5);
    expect(cardBox.x + cardBox.width).toBeLessThanOrEqual(1280 - 11.5);
    expect(cardBox.y).toBeGreaterThanOrEqual(11.5);
    expect(cardBox.y + cardBox.height).toBeLessThanOrEqual(900 - 11.5);
  }
  await expectNoSeriousAxeViolations(page);
  await page.keyboard.press("Escape");
  await expect(preview).toBeHidden();
  // Shortcuts are intentionally ignored while typing in a field.
  await page.keyboard.press("h");
  await expect(page.getByRole("button", { name: "Pan (H)" }).first()).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await page.getByPlaceholder("Search samples").blur();

  const container = page.locator("[data-trim-rect]");
  const before = await readTrimRect(page);
  const panButton = page.getByRole("button", { name: "Pan (H)" }).first();
  const undo = page.getByRole("button", { name: /^Undo/ }).first();
  const undoBefore = await undo.isEnabled();
  await page.keyboard.press("h");
  await expect(panButton).toHaveAttribute("aria-pressed", "true");
  await expect(container).toHaveCSS("cursor", "grab");
  const canvasBox = await container.boundingBox();
  if (!canvasBox) throw new Error("template canvas missing");
  const startX = canvasBox.x + canvasBox.width * 0.58;
  const startY = canvasBox.y + canvasBox.height * 0.56;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 10, startY + 8);
  await expect(container).toHaveCSS("cursor", "grabbing");
  await page.mouse.move(startX + 84, startY + 58, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(30);
  const after = await readTrimRect(page);
  expect(after.x).toBeGreaterThan(before.x + 55);
  expect(after.y).toBeGreaterThan(before.y + 35);
  expect(await undo.isEnabled()).toBe(undoBefore);
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(panButton).toHaveAttribute("aria-pressed", "false");
  await expect(container).not.toHaveCSS("cursor", "grab");
  await expect(container).not.toHaveCSS("cursor", "grabbing");
});
