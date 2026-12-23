import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";

import { expect, test, type Browser, type Page } from "@playwright/test";
import { Client } from "pg";

import { placeholderPriceList } from "../../packages/pricing/src/seed";

import { expectNoSeriousAxeViolations } from "../e2e-phase5/helpers";

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000";
const apiURL = process.env.PLAYWRIGHT_API_URL ?? "http://localhost:4000";
const databaseURL = process.env.DATABASE_URL ?? "postgresql://luma:luma_dev@localhost:5432/luma";
const adminEmail = "phase8-e2e-admin@luma.test";

const screenshots = "docs/screenshots/phase-8-pricing";

let client: Client | undefined;
let designerEmail: string;
let adminUserId: string;
let designerUserId: string;
let adminToken: string;
let designerToken: string;
let baselineVersionId: string;
let equipmentKey: string;
let priorCombinations: Array<{
  size_key: string;
  binding_key: string;
  cover_key: string;
  enabled: boolean;
}> = [];

async function hideDevOverlay(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const hide = () => {
      if (document.getElementById("phase8-hide-dev-overlay")) return;
      const style = document.createElement("style");
      style.id = "phase8-hide-dev-overlay";
      style.textContent = "nextjs-portal{display:none !important}";
      document.head.appendChild(style);
    };
    if (document.head) hide();
    else document.addEventListener("DOMContentLoaded", hide, { once: true });
  });
}

async function signInPage(page: Page, token: string): Promise<void> {
  await hideDevOverlay(page);
  await page
    .context()
    .addCookies([{ name: "authjs.session-token", value: token, domain: "localhost", path: "/" }]);
}

async function openSessionPage(browser: Browser, token: string): Promise<Page> {
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 1280, height: 900 },
  });
  const page = await context.newPage();
  await signInPage(page, token);
  return page;
}

function totalDisplay(page: Page) {
  return page
    .locator("dl > div")
    .filter({ has: page.locator("dt", { hasText: /^Total$/ }) })
    .locator("dd");
}

function mutationHeaders(): Record<string, string> {
  return {
    cookie: `authjs.session-token=${adminToken}`,
    origin: baseURL,
    "content-type": "application/json",
  };
}

async function expectMatchingResponse(
  page: Page,
  action: () => Promise<void>,
  match: (url: string, method: string) => boolean,
  expectedStatus = 200,
): Promise<void> {
  const [response] = await Promise.all([
    page.waitForResponse(
      (candidate) =>
        match(candidate.url(), candidate.request().method()) &&
        candidate.status() === expectedStatus,
    ),
    action(),
  ]);
  if (!response.ok()) throw new Error(`Request failed: ${response.status()} ${response.url()}`);
}

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  mkdirSync(screenshots, { recursive: true });
  const stamp = Date.now();
  designerEmail = `phase8-designer-${stamp}@luma.test`;
  adminToken = randomBytes(32).toString("base64url");
  designerToken = randomBytes(32).toString("base64url");
  equipmentKey = `phase8-wide-roll-${stamp}`;

  const db = new Client({ connectionString: databaseURL });
  client = db;
  await db.connect();

  // Published versions keep a foreign key to the admin who published them and
  // cannot be updated by the immutability trigger, so reuse one test admin.
  const admin = await db.query<{ id: string }>(
    `INSERT INTO users (email, role, name, email_verified, two_factor_enabled)
     VALUES ($1, 'admin', 'Phase 8 Admin', now(), true)
     ON CONFLICT (email) DO UPDATE SET
       role = 'admin',
       name = 'Phase 8 Admin',
       email_verified = COALESCE(users.email_verified, now()),
       two_factor_enabled = true,
       disabled_at = NULL,
       updated_at = now()
     RETURNING id`,
    [adminEmail],
  );
  adminUserId = admin.rows[0]!.id;
  const designer = await db.query<{ id: string }>(
    `INSERT INTO users (email, role, name, email_verified, two_factor_enabled)
     VALUES ($1, 'designer', 'Phase 8 Designer', now(), true)
     RETURNING id`,
    [designerEmail],
  );
  designerUserId = designer.rows[0]!.id;
  await db.query(`DELETE FROM sessions WHERE user_id = $1`, [adminUserId]);

  for (const [token, userId] of [
    [adminToken, adminUserId],
    [designerToken, designerUserId],
  ] as const) {
    await db.query(
      `INSERT INTO sessions (
         session_token, user_id, expires, last_seen_at, two_factor_verified_at, created_at
       ) VALUES ($1, $2, now() + interval '1 hour', now(), now(), now())`,
      [token, userId],
    );
  }

  // Make the test deterministic regardless of earlier local runs: publish a fresh
  // baseline placeholder price list and make it active.
  const list = await db.query<{ id: string }>(
    `SELECT id FROM price_lists WHERE key = 'default' LIMIT 1`,
  );
  const listId = list.rows[0]?.id;
  if (!listId) throw new Error("Default price list is not seeded.");
  await db.query(`DELETE FROM price_list_versions WHERE price_list_id = $1 AND status = 'draft'`, [
    listId,
  ]);
  const maxVersion = await db.query<{ max: number }>(
    `SELECT COALESCE(max(version), 0)::int AS max
       FROM price_list_versions
      WHERE price_list_id = $1`,
    [listId],
  );
  const nextVersion = (maxVersion.rows[0]?.max ?? 0) + 1;
  const inserted = await db.query<{ id: string }>(
    `INSERT INTO price_list_versions (
       price_list_id, version, status, document, change_summary,
       created_by, published_by, published_at
     ) VALUES ($1, $2, 'published', $3::jsonb, $4, $5, $5, now())
     RETURNING id`,
    [
      listId,
      nextVersion,
      JSON.stringify(placeholderPriceList()),
      "Phase 8 e2e baseline",
      adminUserId,
    ],
  );
  baselineVersionId = inserted.rows[0]!.id;
  await db.query(
    `UPDATE price_lists SET active_version_id = $1, updated_at = now() WHERE id = $2`,
    [baselineVersionId, listId],
  );

  // A4 is not printable on the seeded A3+ sheet-fed printer. Add a temporary
  // wide roll printer and enable the two A4 photo-wrap combinations the tests use.
  const equipmentResponse = await fetch(`${apiURL}/v1/admin/print/equipment`, {
    method: "POST",
    headers: mutationHeaders(),
    body: JSON.stringify({
      key: equipmentKey,
      name: `Phase 8 wide roll ${stamp}`,
      kind: "roll-fed",
      status: "in_service",
      maxWidthMm: 900,
      maxHeightMm: 900,
      minWidthMm: 0,
      minHeightMm: 0,
      marginMm: 0,
      borderless: true,
      rotationAllowed: true,
      duplex: false,
      paperMinGsm: 80,
      paperMaxGsm: 300,
      notes: "Temporary equipment for Phase 8 pricing e2e.",
      costFactor: 1,
      sortOrder: 5,
    }),
  });
  if (!equipmentResponse.ok) {
    throw new Error(
      `Could not add wide roll printer (${equipmentResponse.status}): ${await equipmentResponse.text()}`,
    );
  }

  const existing = await db.query<{
    size_key: string;
    binding_key: string;
    cover_key: string;
    enabled: boolean;
  }>(
    `SELECT size_key, binding_key, cover_key, enabled
       FROM print_combinations
      WHERE size_key = 'a4' AND cover_key = 'photo-wrap'`,
  );
  priorCombinations = existing.rows;

  for (const bindingKey of ["hardcover", "layflat"]) {
    const response = await fetch(`${apiURL}/v1/admin/print/combinations`, {
      method: "PATCH",
      headers: mutationHeaders(),
      body: JSON.stringify({
        sizeKey: "a4",
        bindingKey,
        coverKey: "photo-wrap",
        enabled: true,
      }),
    });
    if (!response.ok) {
      throw new Error(
        `Could not enable A4 ${bindingKey} photo-wrap (${response.status}): ${await response.text()}`,
      );
    }
  }
});

test.afterAll(async () => {
  const db = client;
  if (!db) return;
  try {
    await db.query(
      `DELETE FROM price_list_versions v
        USING price_lists l
        WHERE v.price_list_id = l.id AND l.key = 'default' AND v.status = 'draft'`,
    );
    for (const row of priorCombinations) {
      await db.query(
        `UPDATE print_combinations
            SET enabled = $4
          WHERE size_key = $1 AND binding_key = $2 AND cover_key = $3`,
        [row.size_key, row.binding_key, row.cover_key, row.enabled],
      );
    }
    if (equipmentKey) {
      await db.query(`DELETE FROM print_equipment WHERE key = $1`, [equipmentKey]);
    }
    if (baselineVersionId) {
      await db.query(`UPDATE price_lists SET active_version_id = $1 WHERE key = 'default'`, [
        baselineVersionId,
      ]);
    }
    await db.query(`DELETE FROM pricing_bank_accounts WHERE bank_name LIKE 'Phase 8 Test Bank%'`);
    if (designerUserId) {
      await db.query(`DELETE FROM users WHERE id = $1`, [designerUserId]);
    }
    // The reusable test admin stays because published versions reference it and
    // the immutability trigger rejects ON DELETE SET NULL updates.
    if (adminUserId) {
      await db.query(`DELETE FROM sessions WHERE user_id = $1`, [adminUserId]);
    }
  } finally {
    await db.end();
  }
});

test("admin edits the grid, publishes, and quotes the worked example in the calculator", async ({
  page,
}) => {
  await signInPage(page, adminToken);
  await page.goto("/admin/pricing");
  await expect(page.getByRole("heading", { name: "Price list and quote workspace" })).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByText("Prices not reviewed")).toBeVisible();
  await expectNoSeriousAxeViolations(page);
  await page.screenshot({
    path: `${screenshots}/admin-pricing-papers-1280.png`,
    fullPage: true,
  });

  const matteSheet = page.getByLabel("Sheet price matte A4 portrait (ETB)");
  await expect(matteSheet).toHaveValue("18");
  await matteSheet.fill("20");
  const matteSpread = page.getByLabel("Spread override matte A4 portrait (ETB)");
  await matteSpread.fill("40");
  await expect(page.getByText("Unsaved changes")).toBeVisible();

  await page
    .getByLabel(/Change summary \(optional, recorded on the version\)/)
    .fill("Owner reviewed A4 matte and spread override");

  await expectMatchingResponse(
    page,
    () => page.getByRole("button", { name: "Save draft" }).click(),
    (url, method) => url.includes("/v1/admin/pricing/draft") && method === "PUT",
  );
  await expect(
    page.getByText("Draft saved. Published prices are unchanged until you publish."),
  ).toBeVisible();

  await expectMatchingResponse(
    page,
    () => page.getByRole("button", { name: "Publish draft" }).click(),
    (url, method) => url.includes("/v1/admin/pricing/publish") && method === "POST",
  );
  await expect(page.getByText("Price list published and set active.")).toBeVisible();
  await expect(page.getByText("Draft: none")).toBeVisible();
  await expect(page.getByText("Unsaved changes")).toHaveCount(0);

  await page.getByRole("tab", { name: "Quote calculator" }).click();
  await page.getByLabel("Calculator page count").fill("30");
  await page.getByLabel("Calculator size").selectOption("a4");
  await page.getByLabel("Calculator binding", { exact: true }).selectOption("hardcover");
  await page.getByLabel("Calculator cover", { exact: true }).selectOption("photo-wrap");
  await page.getByLabel("Calculator paper", { exact: true }).selectOption("glossy");
  await page.getByRole("button", { name: "Calculate quote" }).click();
  await expect(page.getByRole("heading", { name: "Quote result" })).toBeVisible();
  await expect(totalDisplay(page)).toHaveText("ETB 1,000");
  await expect(page.getByText("per_sheet", { exact: true })).toBeVisible();

  await page.getByLabel("Calculator binding", { exact: true }).selectOption("layflat");
  await page.getByRole("button", { name: "Calculate quote" }).click();
  await expect(totalDisplay(page)).toHaveText("ETB 1,450");
  await expect(page.getByText("per_spread", { exact: true })).toBeVisible();

  await page.getByLabel("Calculator premium board").check();
  await page.getByRole("button", { name: "Calculate quote" }).click();
  await expect(totalDisplay(page)).toHaveText("ETB 1,810");
  await page.screenshot({
    path: `${screenshots}/admin-pricing-calculator-1280.png`,
    fullPage: true,
  });
});

test("CSV export, edit, import and restore round-trip through the draft", async ({ page }) => {
  await signInPage(page, adminToken);
  await page.goto("/admin/pricing");
  await expect(page.getByRole("heading", { name: "Price list and quote workspace" })).toBeVisible({
    timeout: 30_000,
  });
  await page.getByRole("tab", { name: "Versions & CSV" }).click();

  await page.getByRole("button", { name: "Export CSV" }).click();
  const textarea = page.getByLabel("Paper CSV");
  await expect(textarea).toHaveValue(/glossy,Glossy 170 gsm,170,20,true,a4,2000,4000/);
  const originalCsv = await textarea.inputValue();
  const modifiedCsv = originalCsv.replace(
    "glossy,Glossy 170 gsm,170,20,true,a4,2000,4000",
    "glossy,Glossy 170 gsm,170,20,true,a4,2100,4000",
  );
  expect(modifiedCsv).not.toBe(originalCsv);

  await page
    .getByLabel(/Change summary \(optional, recorded on the version\)/)
    .fill("CSV round-trip");
  await textarea.fill(modifiedCsv);
  await expectMatchingResponse(
    page,
    () => page.getByRole("button", { name: "Import CSV" }).click(),
    (url, method) => url.includes("/v1/admin/pricing/import.csv") && method === "POST",
  );
  await expect(page.getByText("Paper prices imported into the draft.")).toBeVisible();

  await page.getByRole("tab", { name: "Papers" }).click();
  await expect(page.getByLabel("Sheet price glossy A4 portrait (ETB)")).toHaveValue("21");
  await expect(page.getByLabel("Spread override glossy A4 portrait (ETB)")).toHaveValue("40");

  await page.getByRole("tab", { name: "Versions & CSV" }).click();
  await textarea.fill(originalCsv);
  await expectMatchingResponse(
    page,
    () => page.getByRole("button", { name: "Import CSV" }).click(),
    (url, method) => url.includes("/v1/admin/pricing/import.csv") && method === "POST",
  );
  await page.getByRole("tab", { name: "Papers" }).click();
  await expect(page.getByLabel("Sheet price glossy A4 portrait (ETB)")).toHaveValue("20");

  await page.getByRole("tab", { name: "Versions & CSV" }).click();
  await expectMatchingResponse(
    page,
    () => page.getByRole("button", { name: "Discard draft" }).click(),
    (url, method) => url.includes("/v1/admin/pricing/draft") && method === "DELETE",
  );
  await expect(
    page.getByText("Draft discarded. The editor now mirrors the active price list."),
  ).toBeVisible();
  await expect(page.getByText("Draft: none")).toBeVisible();
});

test("admin adds, edits and deletes a manual payment bank account", async ({ page }) => {
  await signInPage(page, adminToken);
  await page.goto("/admin/settings/payment");
  await expect(page.getByRole("heading", { name: "Manual payment accounts" })).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByText(/Seeded payment details are placeholders/)).toBeVisible();
  await expect(page.getByText(/EXAMPLE, replace/).first()).toBeVisible();
  await expectNoSeriousAxeViolations(page);
  await page.screenshot({
    path: `${screenshots}/admin-payment-settings-1280.png`,
    fullPage: true,
  });

  await page.getByLabel("New account bank or mobile-money name").fill("Phase 8 Test Bank");
  await page.getByLabel("New account account name").fill("Luma Test");
  await page.getByLabel("New account account number").fill("1234567890");
  await page.getByLabel("New account branch").fill("Addis Ababa");
  await page.getByLabel("New account payment instructions").fill("Use reference PHASE8");
  await page.getByLabel("New account sort order").fill("50");
  await expectMatchingResponse(
    page,
    () => page.getByRole("button", { name: "Add bank account" }).click(),
    (url, method) => url.endsWith("/v1/admin/payment/bank-accounts") && method === "POST",
    201,
  );
  await expect(
    page.getByText("Bank account added. It is visible to customers only while active."),
  ).toBeVisible();

  const card = page
    .locator("form")
    .filter({ has: page.getByRole("heading", { name: "Phase 8 Test Bank", exact: true }) });
  await expect(card).toHaveCount(1);
  await card.getByLabel(/^Account \d+ account name$/).fill("Phase 8 Test Bank Updated");
  await card.getByLabel(/^Account \d+ payment instructions$/).fill("Updated transfer instructions");
  await expectMatchingResponse(
    page,
    () => card.getByRole("button", { name: "Save account" }).click(),
    (url, method) => url.includes("/v1/admin/payment/bank-accounts/") && method === "PATCH",
  );
  await expect(page.getByText("Saved Phase 8 Test Bank.")).toBeVisible();
  await expect(card.getByLabel(/^Account \d+ account name$/)).toHaveValue(
    "Phase 8 Test Bank Updated",
  );

  await expectMatchingResponse(
    page,
    () => card.getByRole("button", { name: "Delete account" }).click(),
    (url, method) => url.includes("/v1/admin/payment/bank-accounts/") && method === "DELETE",
  );
  await expect(page.getByText("Deleted Phase 8 Test Bank.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Phase 8 Test Bank", exact: true })).toHaveCount(
    0,
  );
});

test("designers see redacted pricing until granted read-only access, then prices only", async ({
  browser,
}) => {
  const designerPage = await openSessionPage(browser, designerToken);
  const adminPage = await openSessionPage(browser, adminToken);
  try {
    await designerPage.goto("/admin/pricing");
    await expect(designerPage.getByRole("heading", { name: "Pricing workspace" })).toBeVisible({
      timeout: 30_000,
    });
    await expect(
      designerPage.getByText(/Pricing access has not been granted for your account/),
    ).toBeVisible();
    await expect(designerPage.getByRole("tab", { name: "Papers" })).toHaveCount(0);
    await expect(designerPage.getByText("Glossy 170 gsm")).toHaveCount(0);
    await expect(designerPage.getByRole("button", { name: "Save draft" })).toHaveCount(0);
    await expect(designerPage.getByRole("button", { name: "Publish draft" })).toHaveCount(0);

    await adminPage.goto("/admin/pricing");
    await expect(
      adminPage.getByRole("heading", { name: "Price list and quote workspace" }),
    ).toBeVisible({ timeout: 30_000 });
    await adminPage.getByRole("tab", { name: "Access & audit" }).click();
    await expect(adminPage.getByRole("heading", { name: "Designer price access" })).toBeVisible();
    await expectMatchingResponse(
      adminPage,
      () => adminPage.getByLabel(`Grant access ${designerEmail}`).click(),
      (url, method) => url.includes("/v1/admin/pricing/grants/") && method === "PUT",
    );
    await expect(
      adminPage.getByText(`Read-only price access granted to ${designerEmail}.`),
    ).toBeVisible();
    await expect(adminPage.getByLabel(`Revoke access ${designerEmail}`)).toBeVisible();
    await expect(
      adminPage.getByText("pricing.grant.update", { exact: true }).first(),
    ).toBeVisible();

    await designerPage.reload();
    await expect(
      designerPage.getByRole("heading", { name: "Price list and quote workspace" }),
    ).toBeVisible({ timeout: 30_000 });
    await expect(designerPage.getByText("Read-only price access", { exact: true })).toBeVisible();
    const matteSheet = designerPage.getByLabel("Sheet price matte A4 portrait (ETB)");
    await expect(matteSheet).toBeDisabled();
    await expect(matteSheet).toHaveValue("20");
    await expect(designerPage.getByRole("button", { name: "Save draft" })).toHaveCount(0);
    await expect(designerPage.getByRole("button", { name: "Publish draft" })).toHaveCount(0);
    await expect(designerPage.getByRole("tab", { name: "Access & audit" })).toHaveCount(0);
    await expect(designerPage.getByRole("link", { name: "Payment settings" })).toHaveCount(0);
    await expectNoSeriousAxeViolations(designerPage);
    await designerPage.screenshot({
      path: `${screenshots}/designer-pricing-readonly-1280.png`,
      fullPage: true,
    });

    await expectMatchingResponse(
      adminPage,
      () => adminPage.getByLabel(`Revoke access ${designerEmail}`).click(),
      (url, method) => url.includes("/v1/admin/pricing/grants/") && method === "DELETE",
    );
    await expect(adminPage.getByText(`Price access revoked for ${designerEmail}.`)).toBeVisible();
    await expect(adminPage.getByLabel(`Grant access ${designerEmail}`)).toBeVisible();

    await designerPage.reload();
    await expect(designerPage.getByRole("heading", { name: "Pricing workspace" })).toBeVisible({
      timeout: 30_000,
    });
    await expect(
      designerPage.getByText(/Pricing access has not been granted for your account/),
    ).toBeVisible();
  } finally {
    await designerPage.context().close();
    await adminPage.context().close();
  }
});
