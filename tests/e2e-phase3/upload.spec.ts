import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Route } from "@playwright/test";
import { Client } from "pg";
import sharp from "sharp";

const apiURL = process.env.PLAYWRIGHT_API_URL ?? "http://localhost:4000";
const databaseURL = process.env.DATABASE_URL ?? "postgresql://luma:luma_dev@localhost:5432/luma";
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000";

interface PhotoFixture {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

let fixtureCache: PhotoFixture[] | null = null;

async function photoFixtures(count: number): Promise<PhotoFixture[]> {
  if (!fixtureCache) {
    fixtureCache = await Promise.all(
      Array.from({ length: 24 }, async (_, index) => {
        const hue = (index * 47) % 360;
        const x = 140 + ((index * 137) % 1100);
        const y = 140 + ((index * 91) % 720);
        const svg = Buffer.from(`
          <svg xmlns="http://www.w3.org/2000/svg" width="1400" height="1000">
            <defs>
              <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stop-color="hsl(${hue} 52% 72%)"/>
                <stop offset="1" stop-color="hsl(${(hue + 54) % 360} 48% 38%)"/>
              </linearGradient>
            </defs>
            <rect width="1400" height="1000" fill="url(#g)"/>
            <circle cx="${x}" cy="${y}" r="${90 + (index % 4) * 28}" fill="hsl(${(hue + 180) % 360} 60% 86%)" opacity="0.72"/>
            <path d="M0 ${600 + (index % 5) * 40} Q 420 ${300 + (index % 7) * 45} 760 ${650 + (index % 3) * 50} T 1400 ${520 + (index % 6) * 35}" fill="none" stroke="hsl(${(hue + 30) % 360} 45% 28%)" stroke-width="18" opacity="0.45"/>
          </svg>
        `);
        const buffer = await sharp(svg).jpeg({ quality: 78 }).toBuffer();
        return {
          name: `phase3-${String(index + 1).padStart(2, "0")}.jpg`,
          mimeType: "image/jpeg",
          buffer,
        };
      }),
    );
  }
  return fixtureCache.slice(0, count);
}

async function openProject(page: Page): Promise<string> {
  await page.goto("/start?template=custom-blank-classic");
  await page.getByRole("button", { name: "Continue to photos" }).click();
  await expect(page.getByText("Build the story")).toBeVisible({ timeout: 30_000 });
  const projectId = page.url().match(/\/projects\/([^/]+)\/upload/)?.[1];
  if (!projectId) throw new Error("Project id missing from upload URL");
  return projectId;
}

async function noHorizontalOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

async function expectNoSeriousAxeViolations(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
    .analyze();
  const blocking = results.violations.filter(
    (violation) => violation.impact === "serious" || violation.impact === "critical",
  );
  expect(blocking, JSON.stringify(blocking, null, 2)).toEqual([]);
}

test.describe("Phase 3 projects and uploads", () => {
  test("uploads 5 then 15 photos, counts ready photos and reaches the editor placeholder", async ({
    page,
  }) => {
    await openProject(page);
    await expect(page.getByText("0 of 20 added").first()).toBeVisible();

    await page.locator('input[type="file"][multiple]').setInputFiles(await photoFixtures(5));
    await expect(page.getByText("5 of 20 added").first()).toBeVisible({ timeout: 90_000 });

    await page.locator('input[type="file"][multiple]').setInputFiles(await photoFixtures(15));
    await expect(page.getByText("20 of 20 added").first()).toBeVisible({ timeout: 120_000 });

    const continueButton = page
      .locator("aside")
      .getByRole("button", { name: "Continue to create" });
    await expect(continueButton).toBeEnabled();
    await continueButton.click();

    await expect(
      page.getByRole("heading", { name: "How would you like to create?" }),
    ).toBeVisible();
    await expectNoSeriousAxeViolations(page);
    await expect(page.getByRole("button", { name: "Coming soon" })).toBeDisabled();
    await page.getByRole("link", { name: "Open the editor" }).click();
    await expect(
      page.getByRole("heading", { name: "The editor arrives in the next phase" }),
    ).toBeVisible();
    await expect(page.getByText("Photos in this project")).toBeVisible();
  });

  test("shows a failed upload and recovers when retried", async ({ page }) => {
    await openProject(page);
    let failParts = true;
    const handler = async (route: Route) => {
      if (failParts) {
        await route.fulfill({
          status: 500,
          contentType: "application/problem+json",
          body: JSON.stringify({
            type: "about:blank",
            title: "Temporary storage failure",
            status: 500,
            detail: "The signing service is unavailable.",
          }),
        });
        return;
      }
      await route.continue();
    };
    await page.route("**/v1/projects/**/uploads/**/parts", handler);

    await page.locator('input[type="file"][multiple]').setInputFiles(await photoFixtures(1));
    await expect(page.getByRole("button", { name: "Retry upload" })).toBeVisible({
      timeout: 45_000,
    });

    failParts = false;
    await page.getByRole("button", { name: "Retry upload" }).click();
    await expect(page.getByText("1 of 20 added").first()).toBeVisible({ timeout: 45_000 });
    await page.unroute("**/v1/projects/**/uploads/**/parts", handler);
  });

  test("resumes an interrupted upload after a refresh", async ({ page }) => {
    await openProject(page);
    const delayPut = async (route: Route) => {
      await new Promise((resolve) => setTimeout(resolve, 1_500));
      await route.continue().catch(() => undefined);
    };
    const originals = /\/luma-originals\/originals\//;
    await page.route(originals, delayPut);

    await page.locator('input[type="file"][multiple]').setInputFiles(await photoFixtures(6));
    await expect(page.getByText("Uploading").first()).toBeVisible({ timeout: 15_000 });
    await page.reload();
    await expect(page.getByText("Build the story")).toBeVisible({ timeout: 30_000 });
    await page.unroute(originals, delayPut);

    await expect(page.getByText("6 of 20 added").first()).toBeVisible({ timeout: 90_000 });
  });

  test("pauses while offline and resumes automatically when online", async ({ page, context }) => {
    await openProject(page);
    await context.setOffline(true);
    await expect(
      page.getByText("You are offline. Uploads are paused and will resume when you reconnect."),
    ).toBeVisible();

    await page.locator('input[type="file"][multiple]').setInputFiles(await photoFixtures(1));
    await expect(page.getByText("Waiting")).toBeVisible();
    await expect(page.getByText("0 of 20 added").first()).toBeVisible();

    await context.setOffline(false);
    await expect(page.getByText("1 of 20 added").first()).toBeVisible({ timeout: 60_000 });
  });

  test("works at 360 px with keyboard-operable choices", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto("/start?template=custom-blank-classic");
    await expect(
      page.getByRole("heading", { name: "Start your Custom — Blank Classic" }),
    ).toBeVisible();
    await noHorizontalOverflow(page);

    const sizeChoice = page.getByRole("radio", { name: /20 × 20 cm/ });
    await sizeChoice.focus();
    await page.keyboard.press("Space");
    await expect(sizeChoice).toBeChecked();

    await page.getByRole("button", { name: "Continue to photos" }).click();
    await expect(page.getByText("Build the story")).toBeVisible({ timeout: 30_000 });
    await noHorizontalOverflow(page);
    await expect(page.getByRole("button", { name: "Continue to create" })).toBeDisabled();

    await page.goto("/projects");
    await expect(page.getByRole("heading", { name: "My projects" })).toBeVisible();
    await noHorizontalOverflow(page);
  });

  test("claims a guest draft after sign-in and deletes it with queued cleanup", async ({
    page,
    context,
  }) => {
    const projectId = await openProject(page);
    const db = new Client({ connectionString: databaseURL });
    await db.connect();
    try {
      const token = `phase3-e2e-${crypto.randomUUID()}`;
      const email = `phase3-${crypto.randomUUID()}@luma.test`;
      const user = await db.query<{ id: string }>(
        "insert into users (email, role) values ($1, 'customer') returning id",
        [email],
      );
      const userId = user.rows[0]?.id;
      if (!userId) throw new Error("Failed to create test user");
      await db.query(
        "insert into sessions (session_token, user_id, expires) values ($1, $2, now() + interval '1 hour')",
        [token, userId],
      );
      await context.addCookies([
        {
          name: "authjs.session-token",
          value: token,
          domain: new URL(baseURL).hostname,
          path: "/",
          httpOnly: true,
          sameSite: "Lax",
        },
      ]);

      const claim = await page.evaluate(async (apiUrl) => {
        const response = await fetch(`${apiUrl}/v1/auth/guest/claim`, {
          method: "POST",
          credentials: "include",
        });
        return { status: response.status, body: (await response.json()) as { claimed: boolean } };
      }, apiURL);
      expect(claim.status).toBe(200);
      expect(claim.body.claimed).toBe(true);

      await page.goto("/projects");
      await expect(page.getByRole("heading", { name: "My projects" })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Custom — Blank Classic" })).toBeVisible();

      page.once("dialog", (dialog) => void dialog.accept());
      await page.getByRole("button", { name: "Delete Custom — Blank Classic" }).click();
      await expect(page.getByText("No projects yet")).toBeVisible({ timeout: 15_000 });

      await expect
        .poll(
          async () => {
            const result = await db.query<{ count: string }>(
              "select count(*)::text as count from projects where id = $1",
              [projectId],
            );
            return result.rows[0]?.count;
          },
          { timeout: 30_000 },
        )
        .toBe("0");
    } finally {
      await db.end();
    }
  });

  test("config and upload screens have no serious axe violations", async ({ page }) => {
    await page.goto("/start?template=custom-blank-classic");
    await expect(
      page.getByRole("heading", { name: "Start your Custom — Blank Classic" }),
    ).toBeVisible();
    await expectNoSeriousAxeViolations(page);

    await page.getByRole("button", { name: "Continue to photos" }).click();
    await expect(page.getByText("Build the story")).toBeVisible({ timeout: 30_000 });
    await expectNoSeriousAxeViolations(page);

    await page.goto("/projects");
    await expect(page.getByRole("heading", { name: "My projects" })).toBeVisible();
    await expectNoSeriousAxeViolations(page);
  });
});
