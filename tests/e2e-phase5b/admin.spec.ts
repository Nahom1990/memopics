import { randomBytes } from "node:crypto";

import { expect, test } from "@playwright/test";
import { Client } from "pg";

import { generateTotpCode } from "../../packages/auth/src/two-factor";

const databaseURL = process.env.DATABASE_URL ?? "postgresql://luma:luma_dev@localhost:5432/luma";
const email = `phase5b-${Date.now()}@luma.test`;
const sessionToken = randomBytes(32).toString("base64url");
let client: Client;
let userId: string;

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
  await client.query(`DELETE FROM users WHERE id = $1`, [userId]);
  await client.end();
});

test("enrols TOTP and opens the admin shell", async ({ context, page }) => {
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
  await expect(
    page.getByRole("heading", { name: "Set up two-factor authentication" }),
  ).toBeVisible();

  const key = page.locator("code");
  await expect(key).not.toHaveText("Preparing…");
  const secret = (await key.innerText()).trim();
  expect(secret).toMatch(/^[A-Z2-7]{16,}$/);

  await page.getByLabel("Six-digit code").fill(generateTotpCode(secret));
  await page.getByRole("button", { name: "Verify and enable" }).click();

  await expect(page.getByRole("heading", { name: "Save your recovery codes" })).toBeVisible();
  const recoveryCodes = page.locator("ul.font-mono li");
  await expect(recoveryCodes).toHaveCount(10);

  await page.getByRole("link", { name: "Continue to admin" }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole("heading", { name: /Good to see you/ })).toBeVisible();

  await page.goto("/admin/users");
  await expect(page.getByRole("heading", { name: "Users and access" })).toBeVisible();
  await expect(page.getByRole("table", { name: /Admin user accounts/ })).toBeVisible();

  await page.goto("/admin/audit");
  await expect(page.getByRole("heading", { name: "Audit log" })).toBeVisible();
  await expect(page.getByText("auth.2fa.enabled").first()).toBeVisible();
});
