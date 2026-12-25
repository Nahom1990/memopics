import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";

import { expect, test, type Page } from "@playwright/test";
import { createStarterDocument } from "@photobook/document";
import { expandQuoteForCopies } from "@photobook/orders";
import { listOptions, quote, type PriceList } from "@photobook/pricing";
import { Client } from "pg";

import { expectNoSeriousAxeViolations } from "../e2e-phase5/helpers";

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000";
const apiURL = process.env.PLAYWRIGHT_API_URL ?? "http://localhost:4000";
const databaseURL = process.env.DATABASE_URL ?? "postgresql://luma:luma_dev@localhost:5432/luma";
const screenshots = "docs/screenshots/phase-8b";

function authHeaders(cookie: string): Record<string, string> {
  return { cookie, origin: baseURL, "content-type": "application/json" };
}

async function hideOverlay(page: Page) {
  await page.addInitScript(() => {
    const style = document.createElement("style");
    style.textContent = "nextjs-portal{display:none!important}";
    document.head.appendChild(style);
  });
}

async function addCanvasText(page: Page, viewportName: string) {
  if (viewportName === "mobile") {
    await page.getByRole("tab", { name: "More", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Add text" }).click();
  } else {
    await page.getByRole("button", { name: "Add text" }).click();
  }
  // The text tool enters inline editing immediately; commit real content so the
  // empty-text cleanup does not create a second revision while later steps run.
  const editor = page.getByLabel("Edit text on canvas");
  await editor.fill("Production note");
  await editor.press("Escape");
}

async function openProductionPanel(page: Page, viewportName: string, name: string) {
  if (viewportName === "mobile") {
    await page.getByRole("tab", { name: "More", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name }).click();
  } else {
    await page.getByRole("button", { name }).click();
  }
}

async function createSession(db: Client, role: string, name: string) {
  const email = `phase8b-${role}-${Date.now()}-${Math.random().toString(36).slice(2)}@luma.test`;
  const token = randomBytes(32).toString("base64url");
  const user = await db.query<{ id: string }>(
    `INSERT INTO users (email, role, name, email_verified, two_factor_enabled)
     VALUES ($1,$2,$3,now(),true) RETURNING id`,
    [email, role, name],
  );
  await db.query(
    `INSERT INTO sessions (session_token,user_id,expires,last_seen_at,two_factor_verified_at)
     VALUES ($1,$2,now()+interval '1 hour',now(),now())`,
    [token, user.rows[0]!.id],
  );
  return { email, token, cookie: `authjs.session-token=${token}`, userId: user.rows[0]!.id };
}

async function prepareOrder(page: Page, contactEmail: string) {
  const create = await page.request.post(`${apiURL}/v1/projects`, {
    headers: { origin: baseURL, "idempotency-key": randomBytes(16).toString("hex") },
    data: {
      templateSlug: "custom-blank-classic",
      config: { size: "20x20", binding: "hardcover", cover: "photo-wrap", pageCount: 24 },
    },
  });
  expect(create.status()).toBe(201);
  const project = (await create.json()) as { id: string };
  const cookie = (await page.context().cookies()).map((c) => `${c.name}=${c.value}`).join("; ");
  const document = createStarterDocument({
    projectId: project.id,
    title: "Phase 8 browser book",
    config: { size: "20x20", binding: "hardcover", cover: "photo-wrap", pageCount: 24 },
    photos: [],
    now: "2026-12-04T00:00:00.000Z",
  });
  const save = await page.request.put(`${apiURL}/v1/projects/${project.id}/document`, {
    headers: { cookie, origin: baseURL, "if-match": "0" },
    data: { document },
  });
  expect(save.status()).toBe(200);
  const revision = ((await save.json()) as { revision: number }).revision;
  const pricingRes = await page.request.get(`${apiURL}/v1/pricing/active`);
  const pricing = (await pricingRes.json()) as { version: { id: string }; document: PriceList };
  const config = {
    size: "20x20",
    binding: "hardcover",
    cover: "photo-wrap",
    pageCount: 24,
  } as const;
  const options = listOptions(config, pricing.document);
  const selections = {
    paperKey: options.papers.find((p) => p.available)!.key,
    bindingVariantKey: (
      options.bindings.find((b) => b.available && b.selected) ??
      options.bindings.find((b) => b.available)!
    ).key,
    coverVariantKey: (
      options.covers.find((c) => c.available && c.selected) ??
      options.covers.find((c) => c.available)!
    ).key,
    premiumBoard: false,
    extras: [] as string[],
    copies: 1,
  };
  const expanded = expandQuoteForCopies(
    quote({ ...config, ...selections }, pricing.document, pricing.document.settings),
    1,
    pricing.document.settings.depositPercent,
  );
  const preflightRes = await page.request.post(`${apiURL}/v1/projects/${project.id}/preflight`, {
    headers: { cookie, origin: baseURL },
    data: {},
  });
  expect(preflightRes.ok()).toBe(true);
  const warnings = (
    (await preflightRes.json()) as { issues: Array<{ id: string; severity: string }> }
  ).issues
    .filter((i) => i.severity === "warning")
    .map((i) => i.id);
  const payload = {
    projectId: project.id,
    documentRevision: revision,
    expectedPriceListVersionId: pricing.version.id,
    expectedTotalMinor: expanded.totalMinor,
    selections,
    acknowledgedWarningIds: warnings,
    contact: {
      fullName: "Hana Tesfaye",
      phone: "0911234567",
      email: contactEmail,
      note: "First order",
      deliveryPreference: "pickup",
    },
    privacyConsent: { textVersion: "order-consent-v1", privacyVersion: "privacy-2026-11-30" },
  };
  return { project, payload, expanded, cookie };
}

test.describe.configure({ mode: "serial", timeout: 300_000 });

test("browser checkout, tracking, account order list and admin lifecycle", async ({
  page,
}, testInfo) => {
  const viewportName = testInfo.project.name;
  mkdirSync(screenshots, { recursive: true });
  await hideOverlay(page);
  const db = new Client({ connectionString: databaseURL });
  await db.connect();
  try {
    const admin = await createSession(db, "admin", "Phase 8 Admin");
    const customerEmail = `phase8b-customer-${Date.now()}@luma.test`;
    const prepared = await prepareOrder(page, customerEmail);
    const total = (prepared.expanded.totalMinor / 100).toLocaleString("en-ET");

    await page.goto(`/checkout/${prepared.project.id}`, { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: /Finish your book/i }).first()).toBeVisible({
      timeout: 30_000,
    });
    const summary = page.locator('aside[aria-label="Order summary"]');
    await expect(summary).toContainText(total, { timeout: 30_000 });
    await expectNoSeriousAxeViolations(page);
    await page.screenshot({ path: `${screenshots}/checkout-${viewportName}.png`, fullPage: true });

    // Changing premium board updates the worked total instantly.
    const before = await summary.innerText();
    await page.getByRole("radio", { name: /Premium board pages/i }).check();
    await expect(summary).not.toHaveText(before, { timeout: 5000 });
    const ack = page.getByRole("checkbox", { name: /Order anyway/i });
    if (await ack.isVisible().catch(() => false)) await ack.check();

    await page.getByLabel("Full name").fill("Hana Tesfaye");
    await page.getByLabel("Phone number").fill("0911234567");
    await page.getByLabel(/Email/).fill(customerEmail);
    const consent = page
      .locator("label")
      .filter({ hasText: "I agree to the privacy policy" })
      .locator('input[type="checkbox"]');
    await consent.check();
    const orderResponse = page.waitForResponse(
      (r) => r.url().endsWith("/v1/orders") && r.request().method() === "POST",
    );
    await expect(page.getByRole("button", { name: /Place order/i })).toBeEnabled({ timeout: 5000 });
    await page.getByRole("button", { name: /Place order/i }).click();
    const response = await orderResponse;
    if (response.status() === 200 || response.status() === 201) {
      const order = ((await response.json()) as { order: { code: string; id: string } }).order;
      await expect(page).toHaveURL(new RegExp(`/orders/${order.code}`), { timeout: 20_000 });
      await expect(page.getByText(order.code, { exact: false }).first()).toBeVisible();
      await expectNoSeriousAxeViolations(page);
      await page.screenshot({
        path: `${screenshots}/confirmation-${viewportName}.png`,
        fullPage: true,
      });

      // Tracking: wrong phone and unknown code are indistinguishable generic responses.
      await page.goto("/track");
      await page.getByLabel("Order number").fill(order.code);
      await page.getByLabel("Phone number").fill("0911000000");
      await page.getByRole("button", { name: /Track/i }).click();
      const wrongMessage = await page.getByRole("alert").last().innerText();
      await page.getByLabel("Order number").fill("LUMA-AAAA-AAAA-0");
      await page.getByLabel("Phone number").fill("0911000000");
      await page.getByRole("button", { name: /Track/i }).click();
      await expect(page.getByRole("alert").last()).toHaveText(wrongMessage);
      await page.getByLabel("Order number").fill(order.code);
      await page.getByLabel("Phone number").fill("0911234567");
      await page.getByRole("button", { name: /Track/i }).click();
      await expect(page.getByText(order.code, { exact: false }).first()).toBeVisible();
      await expectNoSeriousAxeViolations(page);
      await page.screenshot({
        path: `${screenshots}/tracking-${viewportName}.png`,
        fullPage: true,
      });

      // Admin records deposit and advances status through browser-visible lifecycle.
      const detail = await page.request.get(`${apiURL}/v1/admin/orders/${order.id}`, {
        headers: authHeaders(admin.cookie),
      });
      const adminOrder = (
        (await detail.json()) as { order: { depositMinor: number; revision: number } }
      ).order;
      const payment = await page.request.post(`${apiURL}/v1/admin/orders/${order.id}/payments`, {
        headers: authHeaders(admin.cookie),
        data: { amountMinor: adminOrder.depositMinor, bankName: "CBE", reference: "PHASE8B-REF" },
      });
      expect(payment.status()).toBe(201);
      let revision = adminOrder.revision;
      for (const body of [
        { status: "payment_received", productionStage: null },
        { status: "in_progress", productionStage: "Printing" },
        { status: "ready", productionStage: null },
      ]) {
        const r = await page.request.patch(`${apiURL}/v1/admin/orders/${order.id}/status`, {
          headers: authHeaders(admin.cookie),
          data: {
            ...body,
            revision,
            reopen: false,
            customerMessage: "Production update from Luma",
          },
        });
        expect(r.status(), await r.text()).toBe(200);
        revision = ((await r.json()) as { order: { revision: number } }).order.revision;
      }

      // Claim guest order by signing in with same email and see it under My orders.
      const customer = await createSession(db, "customer", "Hana Tesfaye");
      await db.query("UPDATE users SET email=$1 WHERE id=$2", [customerEmail, customer.userId]);
      await page
        .context()
        .addCookies([
          { name: "authjs.session-token", value: customer.token, domain: "localhost", path: "/" },
        ]);
      await page.goto("/orders");
      await expect(page.getByText(order.code).first()).toBeVisible({ timeout: 20_000 });
      await expectNoSeriousAxeViolations(page);
      await page.screenshot({
        path: `${screenshots}/my-orders-${viewportName}.png`,
        fullPage: true,
      });
      await page.goto(`/orders/${order.code}`);
      await expect(page.getByText(/Production update from Luma|ready/i).first()).toBeVisible();
      await expect(page.getByRole("button", { name: /Download|Export PDF/i })).toHaveCount(0);
      await expect(page.getByRole("link", { name: /Download|Export PDF/i })).toHaveCount(0);
      await page.screenshot({
        path: `${screenshots}/order-detail-${viewportName}.png`,
        fullPage: true,
      });

      // Admin list, detail, production copy and printable order sheet.
      await page.context().clearCookies();
      await page
        .context()
        .addCookies([
          { name: "authjs.session-token", value: admin.token, domain: "localhost", path: "/" },
        ]);
      await page.goto("/admin/orders");
      await expect(page.getByText(order.code).first()).toBeVisible({ timeout: 30_000 });
      await expectNoSeriousAxeViolations(page);
      await page.screenshot({
        path: `${screenshots}/admin-orders-${viewportName}.png`,
        fullPage: true,
      });
      await page.goto(`/admin/orders/${order.id}`);
      await expect(page.getByRole("heading", { name: order.code })).toBeVisible({
        timeout: 30_000,
      });
      await expect(page.getByText("Consent record")).toBeVisible();
      await expect(page.getByText(/Use these details|Internal notes/).first()).toBeVisible();
      await expectNoSeriousAxeViolations(page);
      await page.screenshot({
        path: `${screenshots}/admin-order-detail-${viewportName}.png`,
        fullPage: true,
      });
      const projectDocumentBefore = (
        await db.query<{ revision: number; document: Record<string, unknown> }>(
          "select revision, document from documents where project_id = $1",
          [prepared.project.id],
        )
      ).rows[0];
      expect(projectDocumentBefore).toBeTruthy();
      await page.goto(`/admin/orders/${order.id}/production`);
      await expect(page.getByText(`Customer's final version, order ${order.code}`)).toBeVisible({
        timeout: 30_000,
      });
      await page.getByRole("button", { name: /Create production copy/i }).click();
      await expect(page.locator("[data-editor]")).toBeVisible({ timeout: 30_000 });
      await expect(
        page.locator("[data-editor] p:visible", { hasText: order.code }).first(),
      ).toBeVisible({ timeout: 30_000 });

      const beforeEditRes = await page.request.get(
        `${apiURL}/v1/admin/orders/${order.id}/production-copy`,
        { headers: authHeaders(admin.cookie) },
      );
      expect(beforeEditRes.ok()).toBe(true);
      const beforeEdit = (await beforeEditRes.json()) as {
        customerDocument: Record<string, unknown>;
        productionCopy: { revision: number; document: Record<string, unknown> };
      };
      expect(beforeEdit.productionCopy.revision).toBe(1);

      const adminSave = page.waitForResponse(
        (r) =>
          r.url().endsWith(`/v1/admin/orders/${order.id}/production-copy`) &&
          r.request().method() === "PUT",
        { timeout: 30_000 },
      );
      await addCanvasText(page, viewportName);
      const adminSaveResponse = await adminSave;
      expect(adminSaveResponse.status(), await adminSaveResponse.text()).toBe(200);

      const afterAdminRes = await page.request.get(
        `${apiURL}/v1/admin/orders/${order.id}/production-copy`,
        { headers: authHeaders(admin.cookie) },
      );
      const afterAdmin = (await afterAdminRes.json()) as {
        customerDocument: Record<string, unknown>;
        productionCopy: { revision: number; document: Record<string, unknown> };
      };
      expect(afterAdmin.productionCopy.revision).toBe(2);
      expect(afterAdmin.customerDocument).toEqual(beforeEdit.customerDocument);
      expect(afterAdmin.productionCopy.document).not.toEqual(beforeEdit.customerDocument);

      await expectNoSeriousAxeViolations(page);
      await page.screenshot({
        path: `${screenshots}/admin-production-copy-${viewportName}.png`,
        fullPage: false,
      });

      await openProductionPanel(page, viewportName, "Customer's final version");
      const compareDialog = page.getByRole("dialog");
      await expect(compareDialog.getByRole("heading", { name: "Compare versions" })).toBeVisible();
      await expect(
        compareDialog.getByRole("tab", { name: "Customer's final version" }),
      ).toBeVisible();
      await expect(
        compareDialog.getByRole("tab", { name: "Latest saved production copy" }),
      ).toBeEnabled();
      await page.keyboard.press("Escape");
      await expect(compareDialog).toHaveCount(0);

      // Designers can reopen the same canvas editor and save another revision.
      const designer = await createSession(db, "designer", "Phase 8 Designer");
      await page.context().clearCookies();
      await page
        .context()
        .addCookies([
          { name: "authjs.session-token", value: designer.token, domain: "localhost", path: "/" },
        ]);
      await page.goto(`/admin/orders/${order.id}/production`);
      await expect(page.locator("[data-editor]")).toBeVisible({ timeout: 30_000 });
      await expect(
        page.locator("[data-editor] p:visible", { hasText: order.code }).first(),
      ).toBeVisible({ timeout: 30_000 });
      const designerSave = page.waitForResponse(
        (r) =>
          r.url().endsWith(`/v1/admin/orders/${order.id}/production-copy`) &&
          r.request().method() === "PUT",
        { timeout: 30_000 },
      );
      await addCanvasText(page, viewportName);
      const designerSaveResponse = await designerSave;
      expect(designerSaveResponse.status(), await designerSaveResponse.text()).toBe(200);
      const afterDesignerRes = await page.request.get(
        `${apiURL}/v1/admin/orders/${order.id}/production-copy`,
        { headers: authHeaders(designer.cookie) },
      );
      const afterDesigner = (await afterDesignerRes.json()) as {
        customerDocument: Record<string, unknown>;
        productionCopy: { revision: number };
      };
      expect(afterDesigner.productionCopy.revision).toBe(3);
      expect(afterDesigner.customerDocument).toEqual(beforeEdit.customerDocument);

      await page.context().clearCookies();
      await page
        .context()
        .addCookies([
          { name: "authjs.session-token", value: admin.token, domain: "localhost", path: "/" },
        ]);
      await page.goto(`/admin/orders/${order.id}/production`);
      await expect(page.locator("[data-editor]")).toBeVisible({ timeout: 30_000 });
      await openProductionPanel(page, viewportName, "Revisions & reset");
      const revisionsDialog = page.getByRole("dialog");
      await expect(revisionsDialog.getByText("Current working revision:")).toContainText(
        "Revision 3",
      );
      await expect(revisionsDialog.getByText("Revision 3").first()).toBeVisible();
      await revisionsDialog.getByLabel("Reset reason").fill("Reset from browser coverage");
      page.once("dialog", (dialog) => void dialog.accept());
      const resetReload = page.waitForEvent("framenavigated");
      const resetResponse = page.waitForResponse(
        (r) =>
          r.url().endsWith(`/v1/admin/orders/${order.id}/production-copy/reset`) &&
          r.request().method() === "POST",
      );
      await revisionsDialog.getByRole("button", { name: "Reset production copy" }).click();
      expect((await resetResponse).status()).toBe(200);
      await resetReload;
      await expect(page.locator("[data-editor]")).toBeVisible({ timeout: 30_000 });
      const afterResetRes = await page.request.get(
        `${apiURL}/v1/admin/orders/${order.id}/production-copy`,
        { headers: authHeaders(admin.cookie) },
      );
      const afterReset = (await afterResetRes.json()) as {
        customerDocument: Record<string, unknown>;
        productionCopy: { revision: number };
      };
      expect(afterReset.productionCopy.revision).toBe(1);
      expect(afterReset.customerDocument).toEqual(beforeEdit.customerDocument);
      const projectDocumentAfter = (
        await db.query<{ revision: number; document: Record<string, unknown> }>(
          "select revision, document from documents where project_id = $1",
          [prepared.project.id],
        )
      ).rows[0];
      expect(projectDocumentAfter).toEqual(projectDocumentBefore);

      await page.goto(`/admin/order-sheet/${order.id}`);
      await expect(page.getByRole("heading", { name: order.code })).toBeVisible({
        timeout: 30_000,
      });
      await expect(page.getByText("Production stage")).toBeVisible();
      await page.screenshot({
        path: `${screenshots}/admin-order-sheet-${viewportName}.png`,
        fullPage: true,
      });
    } else {
      const body = await response.text();
      throw new Error(`Place order failed: ${response.status()} ${body}`);
    }
  } finally {
    await db.end();
  }
});
