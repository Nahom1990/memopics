import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";
import sharp from "sharp";

import { generateTotpCode } from "../../packages/auth/src/two-factor";

const databaseURL = process.env.DATABASE_URL ?? "postgresql://luma:luma_dev@localhost:5432/luma";
const stamp = Date.now();
const email = `phase5b-assets-${stamp}@luma.test`;
const prefix = `phase5b-assets-${stamp}`;
const templateSlug = `${prefix}-template`;
const templateName = `Phase 5B asset template ${stamp}`;
const sampleName = `${prefix}-slot-sample`;
const sessionToken = randomBytes(32).toString("base64url");
let client: Client;
let userId: string;

async function expectNoSeriousAxe(page: Page, selector?: string) {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const builder = new AxeBuilder({ page });
      if (selector) builder.include(selector);
      const results = await builder.analyze();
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
  try {
    await expect(key).not.toHaveText("Preparing…", { timeout: 10_000 });
  } catch {
    // The dev API can restart while the first page compiles; retry the enrol
    // request once instead of treating a transient startup as a test failure.
    await page.reload();
  }
  await expect(key).not.toHaveText("Preparing…", { timeout: 30_000 });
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
}

async function makeFiles() {
  const palette = [
    { r: 184, g: 92, b: 56 },
    { r: 40, g: 94, b: 88 },
    { r: 201, g: 154, b: 72 },
    { r: 96, g: 72, b: 128 },
    { r: 70, g: 120, b: 180 },
  ];
  const files: Array<{ name: string; mimeType: string; buffer: Buffer }> = [];
  for (let index = 0; index < 9; index += 1) {
    const color = palette[index % palette.length]!;
    const pipeline = sharp({
      create: { width: 1600, height: 1200, channels: 3, background: color },
    });
    const variant = index % 3;
    if (variant === 0) {
      files.push({
        name: `${prefix}-${String(index + 1).padStart(2, "0")}.jpg`,
        mimeType: "image/jpeg",
        buffer: await pipeline.jpeg({ quality: 88 }).toBuffer(),
      });
    } else if (variant === 1) {
      files.push({
        name: `${prefix}-${String(index + 1).padStart(2, "0")}.png`,
        mimeType: "image/png",
        buffer: await pipeline.png().toBuffer(),
      });
    } else {
      files.push({
        name: `${prefix}-${String(index + 1).padStart(2, "0")}.webp`,
        mimeType: "image/webp",
        buffer: await pipeline.webp({ quality: 86 }).toBuffer(),
      });
    }
  }
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1200" width="1600" height="1200">
  <script>alert("never")</script>
  <rect width="1600" height="1200" fill="#e7d6c4" onclick="alert('never')"/>
  <circle cx="800" cy="600" r="320" fill="#b85c38"/>
</svg>`;
  files.push({
    name: `${prefix}-10.svg`,
    mimeType: "image/svg+xml",
    buffer: Buffer.from(svg),
  });
  return files;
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
  await client.query(`DELETE FROM templates WHERE slug LIKE $1`, [`${prefix}%`]);
  await client.query(`DELETE FROM template_assets WHERE name LIKE $1`, [`${prefix}%`]);
  await client.query(`DELETE FROM users WHERE id = $1`, [userId]);
  await client.end();
});

test("uploads assets, authors template media, publishes and round-trips a package", async ({
  page,
}) => {
  test.setTimeout(300_000);
  await signIn(page, sessionToken);

  await page.goto("/admin/assets");
  await expect(page.getByRole("heading", { name: "Asset library", level: 1 })).toBeVisible();
  await expectNoSeriousAxe(page);
  await page.screenshot({
    path: "docs/screenshots/phase-5b/assets-1280.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 768, height: 1024 });
  await expectNoSeriousAxe(page);
  await page.screenshot({
    path: "docs/screenshots/phase-5b/assets-768.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 1280, height: 900 });

  const searchTerm = String(stamp);
  const files = await makeFiles();
  await page.getByTestId("asset-dropzone").evaluate(
    (element, payload) => {
      const transfer = new DataTransfer();
      for (const file of payload) {
        const bytes = Uint8Array.from(atob(file.base64), (character) => character.charCodeAt(0));
        transfer.items.add(new File([bytes], file.name, { type: file.type }));
      }
      element.dispatchEvent(
        new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: transfer }),
      );
    },
    files.map((file) => ({
      name: file.name,
      type: file.mimeType,
      base64: file.buffer.toString("base64"),
    })),
  );

  await expect(page.getByRole("dialog", { name: "Upload assets" })).toBeVisible();
  await page.getByLabel("Shared licence").selectOption("CC0 1.0");
  await page.getByLabel("Licence details / free text").fill(`Studio scan ${stamp}`);
  await page.getByLabel("Tags (comma separated)").fill(`phase5b,${prefix}`);
  await page.getByLabel(/Cleared for public\/customer use/).check();
  await expectNoSeriousAxe(page);
  await page.getByRole("button", { name: "Start upload" }).click();
  await expect(page.getByText("10/10 ready")).toBeVisible({ timeout: 120_000 });
  const cleaned = page.getByText(/SVG cleaned/).last();
  await cleaned.scrollIntoViewIfNeeded();
  await expect(cleaned).toBeVisible();
  await page.screenshot({
    path: "docs/screenshots/phase-5b/asset-upload-1280.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "Close", exact: true }).click();

  await page.reload();
  await page.getByLabel("Search").fill(searchTerm);
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(page.getByText("10 assets shown")).toBeVisible({ timeout: 30_000 });
  await page.getByLabel("Select all shown").check();
  await page.getByPlaceholder("shared, wedding").fill(`bulk-${stamp}`);
  await page.getByLabel("Public use").selectOption("true");
  await page.getByRole("button", { name: "Apply to 10" }).click();
  await expect(page.getByText("Updated licence details for 10 asset(s).")).toBeVisible();
  await page.getByLabel("Tag").fill(`bulk-${stamp}`);
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(page.getByText("10 assets shown")).toBeVisible();
  await page.getByLabel("Kind").selectOption("sample_photo");
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(page.getByText("10 assets shown")).toBeVisible();

  // A rejected file stays visible as a failure without corrupting the batch.
  await page.getByRole("button", { name: "Upload", exact: true }).first().click();
  await page
    .locator('input[type="file"]')
    .last()
    .setInputFiles({
      name: `${prefix}-rejected.txt`,
      mimeType: "text/plain",
      buffer: Buffer.from("not an image"),
    });
  await expect(page.getByRole("dialog", { name: "Upload assets" })).toBeVisible();
  await page.getByRole("button", { name: "Start upload" }).click();
  await expect(
    page.getByText(/not a JPEG|unsupported|not supported|file type/i).last(),
  ).toBeVisible({
    timeout: 30_000,
  });
  await page.getByRole("button", { name: "Close", exact: true }).click();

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
  const templateId = new URL(page.url()).pathname.split("/")[3]!;
  await page.getByRole("tab", { name: "Images" }).click();
  await expect(page.getByRole("heading", { name: "Sample photos" })).toBeVisible();
  await page.locator("#template-panel-images input[type=file]").setInputFiles({
    name: `${sampleName}.png`,
    mimeType: "image/png",
    buffer: files[1]!.buffer,
  });
  await expect(page.getByRole("dialog", { name: "Upload template sample photos" })).toBeVisible();
  await page.getByLabel("Shared licence").selectOption("CC0 1.0");
  await page.getByLabel("Tags (comma separated)").fill(`slot-${stamp}`);
  await page.getByLabel(/Cleared for public\/customer use/).check();
  await page.getByRole("button", { name: "Start upload" }).click();
  await expect(page.getByText("1/1 ready")).toBeVisible({ timeout: 120_000 });
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByPlaceholder("Search samples").fill(`slot-${stamp}`);
  const sampleButton = page.getByRole("button", {
    name: new RegExp(sampleName.replaceAll("-", " ")),
  });
  await expect(sampleButton).toBeVisible();
  await sampleButton.click();
  await expect(page.getByText("1 element selected")).toBeVisible();
  await page.getByRole("button", { name: "Theme settings", exact: true }).click();
  const themeDialog = page.getByRole("dialog", { name: "Theme settings" });
  await themeDialog.getByLabel("Display font").fill("Playfair Display");
  await themeDialog.getByRole("button", { name: "Apply theme" }).click();
  await expect(themeDialog).toBeHidden();
  await expectNoSeriousAxe(page, "#template-panel-images");
  await page.screenshot({
    path: "docs/screenshots/phase-5b/template-samples-1280.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 768, height: 1024 });
  await expectNoSeriousAxe(page, "#template-panel-images");
  await page.screenshot({
    path: "docs/screenshots/phase-5b/template-samples-768.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText(/Draft saved|Saved/).last()).toBeVisible({ timeout: 30_000 });

  await page.goto(`/admin/templates/${templateId}`);
  await page.getByRole("button", { name: "Choose cover" }).click();
  await page
    .getByRole("dialog", { name: "Choose cover image" })
    .getByRole("button", { name: new RegExp(`${stamp}\\s+01`) })
    .click();
  await page.getByRole("button", { name: "Apply selection" }).click();
  await expect(page.getByLabel(/Cover alt text/)).toHaveValue(new RegExp(`${stamp}\\s+01`));

  await page.getByRole("button", { name: "Manage gallery" }).click();
  const gallery = page.getByRole("dialog", { name: "Choose gallery images" });
  await gallery.getByRole("button", { name: new RegExp(`${stamp}\\s+02`) }).click();
  await gallery.getByRole("button", { name: new RegExp(`${stamp}\\s+03`) }).click();
  await gallery.getByRole("button", { name: "Apply selection" }).click();
  await page.getByLabel("Alt text for image 1").fill("Gallery image one");
  await page.getByLabel("Alt text for image 2").fill("Gallery image two");
  await page.getByRole("button", { name: "Save template details" }).click();
  await expect(page).toHaveURL(/message=Template%20details%20saved/);
  await expect(page.getByText("Template details saved.")).toBeVisible();

  await page.getByRole("link", { name: "Open editor" }).click();
  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByRole("dialog", { name: "Publish this template" })).toBeVisible();
  const acknowledge = page.getByLabel(/I have reviewed the warnings/);
  if (await acknowledge.isVisible().catch(() => false)) await acknowledge.check();
  await page.getByRole("button", { name: "Publish immutable version" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Published v1" }).last()).toBeVisible({
    timeout: 30_000,
  });

  await page.goto(`/templates/${templateSlug}`);
  await expect(page.getByRole("heading", { name: templateName, level: 1 })).toBeVisible({
    timeout: 30_000,
  });
  await expect(
    page.getByRole("button", { name: new RegExp(`Open ${templateName} gallery preview`) }),
  ).toBeVisible();
  const cover = page.getByRole("img", { name: new RegExp(`${templateName} preview 1 of`) });
  await expect(cover).toBeVisible();
  const coverSource = await cover.getAttribute("src");
  expect(decodeURIComponent(coverSource ?? "")).toContain("/luma-derivatives/");
  await expect
    .poll(async () => cover.evaluate((element) => (element as HTMLImageElement).naturalWidth), {
      timeout: 30_000,
    })
    .toBeGreaterThan(0);
  await page.screenshot({
    path: "docs/screenshots/phase-5b/template-storefront-cover-1280.png",
    fullPage: true,
  });

  const apiURL = process.env.PLAYWRIGHT_API_URL ?? "http://localhost:4000";
  const catalogResponse = await fetch(`${apiURL}/v1/catalog/templates/${templateSlug}`);
  expect(catalogResponse.ok).toBe(true);
  const catalog = (await catalogResponse.json()) as {
    preview: {
      document: {
        cover: { elements?: Array<{ type?: string; photoId?: string | null }> };
        spreads: Array<{ elements?: Array<{ type?: string; photoId?: string | null }> }>;
      };
      photos: Record<string, string>;
    };
  };
  const samplePhotoIds = new Set(Object.keys(catalog.preview.photos));
  const sampleUrls = Object.values(catalog.preview.photos);
  const samplePaths = sampleUrls.map((url) => new URL(url, apiURL).pathname);
  expect(samplePaths.length).toBeGreaterThan(0);
  const hasSample = (spread: { elements?: Array<{ type?: string; photoId?: string | null }> }) =>
    (spread.elements ?? []).some(
      (element) =>
        element.type === "photo-frame" &&
        typeof element.photoId === "string" &&
        samplePhotoIds.has(element.photoId),
    );
  const interiorEntry = catalog.preview.document.spreads.findIndex(hasSample);
  const sampleEntry = hasSample(catalog.preview.document.cover)
    ? 0
    : interiorEntry >= 0
      ? interiorEntry + 1
      : -1;
  expect(sampleEntry).toBeGreaterThanOrEqual(0);

  const requestedUrls = new Set<string>();
  page.on("request", (request) => requestedUrls.add(request.url()));
  await page.getByRole("button", { name: /Flip through published v/ }).click();
  const previewDialog = page.getByRole("dialog", { name: /Preview of/ });
  await expect(previewDialog).toBeVisible({ timeout: 30_000 });
  const totalEntries = catalog.preview.document.spreads.length + 2;
  await expect(previewDialog).toContainText(`1 of ${totalEntries}`);
  const previewFontCss = await page.locator("[data-template-preview-fonts]").textContent();
  expect(previewFontCss).toContain("Playfair Display");
  await expect
    .poll(() =>
      page.evaluate(async () => {
        await document.fonts.ready;
        return [...document.fonts].some(
          (face) =>
            face.family.replaceAll('"', "").replaceAll("'", "") === "Playfair Display" &&
            face.status === "loaded",
        );
      }),
    )
    .toBe(true);
  for (let entry = 0; entry < sampleEntry; entry += 1) {
    await previewDialog.getByRole("button", { name: "Next spread" }).click();
  }
  await expect
    .poll(
      () =>
        samplePaths.some((path) =>
          [...requestedUrls].some((requestedUrl) => {
            try {
              return new URL(requestedUrl).pathname === path;
            } catch {
              return false;
            }
          }),
        ),
      { timeout: 30_000 },
    )
    .toBe(true);
  await page.screenshot({
    path: "docs/screenshots/phase-5b/template-published-preview-1280.png",
  });
  await page.keyboard.press("End");
  await expect(previewDialog).toContainText("Back cover");
  await expect(previewDialog).toContainText(`${totalEntries} of ${totalEntries}`);
  await previewDialog.getByRole("button", { name: "Close preview" }).click();

  await page.goto(`/admin/templates/${templateId}`);
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("link", { name: "Export package" }).click();
  const download = await downloadPromise;
  const downloadedPath = await download.path();
  if (!downloadedPath) throw new Error("Missing exported package");
  const packageBytes = await readFile(downloadedPath);

  await page.goto("/admin/templates");
  await page
    .getByLabel("Package zip")
    .setInputFiles({ name: `${prefix}.zip`, mimeType: "application/zip", buffer: packageBytes });
  await page.getByRole("button", { name: "Validate and preview" }).click();
  await expect(page.getByRole("heading", { name: "Preview" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/0 missing files/)).toBeVisible();
  await page.getByRole("button", { name: "Import as drafts" }).click();
  await expect(page.getByText(/Imported 1 template as drafts/i)).toBeVisible({ timeout: 30_000 });
});
