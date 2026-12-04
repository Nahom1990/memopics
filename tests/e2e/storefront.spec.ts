import { expect, test, type Page } from "@playwright/test";

const consentKey = "luma.cookie-consent";

async function visit(page: Page, path: string) {
  await page.addInitScript((key) => localStorage.setItem(key, "essential"), consentKey);
  await page.goto(path);
}

async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

test.describe("Public storefront", () => {
  test("renders the home hero, how-it-works and catalog from the API", async ({ page }) => {
    await visit(page, "/");

    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Life, in pages.");
    await expect(page.getByText("Moments into memories.").first()).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "From camera roll to a book on the shelf." }),
    ).toBeVisible();
    await expect(page.getByText("From ETB 2,199").first()).toBeVisible();
    await expect(page.locator("script[type='application/ld+json']").first()).not.toBeEmpty();
  });

  test("syncs filters to the URL and keeps the Custom books visible", async ({ page }) => {
    await visit(page, "/");

    const groupFilters = page.getByRole("navigation", { name: "Filter templates by group" });
    await groupFilters.getByRole("link", { name: /Gifts/ }).click();
    await expect(page).toHaveURL(/\?group=gifts$/);
    await expect(page.getByText("4 templates in Gifts")).toBeVisible();

    const subFilters = page.getByRole("list", { name: "Filter templates by subgroup" });
    await expect(subFilters.getByRole("link", { name: /For baby/ })).toBeVisible();
    await subFilters.getByRole("link", { name: /For baby/ }).click();
    await expect(page).toHaveURL(/\?group=gifts&sub=gifts-for-baby$/);
    await expect(page.getByText("2 templates in For baby")).toBeVisible();

    const titles = page.locator("#templates article h3");
    await expect(titles).toHaveCount(4);
    await expect(page.getByRole("heading", { name: "Baby — First Year" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Custom — Blank Classic" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Custom — Blank Square" })).toBeVisible();

    await subFilters.getByRole("link", { name: /For me/ }).click();
    await expect(page).toHaveURL(/\?group=gifts&sub=gifts-for-me$/);
    await expect(page.getByText("0 templates in For me")).toBeVisible();
    await expect(page.getByText("No templates in this edit yet.")).toBeVisible();
    await expect(titles).toHaveCount(2);

    await groupFilters.getByRole("link", { name: "All" }).click();
    await expect.poll(() => new URL(page.url()).search).toBe("");
    await expect(titles).toHaveCount(31);
  });

  test("server-renders filtered results in the HTML response", async ({ request }) => {
    const response = await request.get("/?group=gifts&sub=gifts-for-baby");
    expect(response.ok()).toBeTruthy();
    const html = await response.text();

    expect(html).toContain("Baby — First Year");
    expect(html).toContain("Baby — Month by Month");
    expect(html).toContain("Custom — Blank Classic");
    expect(html).toContain("2 templates in For baby");
  });

  test("shows a friendly retry state when the catalog request fails", async ({ page }) => {
    await visit(page, "/");
    await page.route("**/v1/catalog/templates*", (route) => route.abort());

    const groupFilters = page.getByRole("navigation", { name: "Filter templates by group" });
    await groupFilters.getByRole("link", { name: /Gifts/ }).click();
    await expect(page.getByRole("alert").filter({ hasText: "taking a moment" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Custom — Blank Classic" })).toBeVisible();

    await page.unroute("**/v1/catalog/templates*");
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByText("4 templates in Gifts")).toBeVisible();
  });

  test("opens a template quick view and navigates to the start stub", async ({ page }) => {
    await visit(page, "/");

    const card = page.locator("#templates article").filter({ hasText: "Baby — First Year" });
    await card.getByRole("button", { name: /Quick view: Baby — First Year/ }).click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("heading", { name: "Baby — First Year" })).toBeVisible();
    await expect(dialog).toContainText("20 × 20 cm");
    await expect(dialog).toContainText("From ETB 2,199");
    await page.keyboard.press("Escape");
    await expect(dialog).not.toBeVisible();

    await card.getByRole("link", { name: "Start my design" }).click();
    await expect(page).toHaveURL(/\/start\?template=baby-first-year$/);
    await expect(page.getByRole("heading", { name: "Start your Baby — First Year" })).toBeVisible();
    await expect(page.getByText("Your starting point")).toBeVisible();
    await expect(page.getByRole("button", { name: "Continue to photos" })).toBeEnabled();
  });

  test("renders the detail, FAQ, about and legal draft pages", async ({ page }) => {
    await visit(page, "/templates/baby-first-year");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Baby — First Year");
    await expect(page.getByText("From ETB 2,199")).toBeVisible();
    const productLd = await page
      .locator("script[type='application/ld+json']")
      .evaluateAll((nodes) => nodes.map((node) => node.textContent ?? "").join("\n"));
    expect(productLd).toContain('"@type":"Product"');

    await visit(page, "/faq");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Frequently asked questions");
    const question = page.getByText("What is Luma?", { exact: true });
    await question.click();
    await expect(page.getByText(/small editorial photo book studio/)).toBeVisible();
    const faqLd = await page
      .locator("script[type='application/ld+json']")
      .evaluateAll((nodes) => nodes.map((node) => node.textContent ?? "").join("\n"));
    expect(faqLd).toContain('"@type":"FAQPage"');

    await visit(page, "/about");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "A quieter way to make a photo book",
    );
    await expect(page.getByText("Placeholder team — replace before launch.")).toBeVisible();

    await visit(page, "/legal/privacy");
    await expect(page.getByText("Draft, not yet legally reviewed.")).toBeVisible();
    await expect(
      page.getByText("These pages are not final and must be reviewed before launch."),
    ).toBeVisible();
  });

  test("remembers essential-cookie consent", async ({ page }) => {
    await page.goto("/");
    const banner = page.getByRole("complementary", { name: "A short note on cookies" });
    await expect(banner).toBeVisible();
    await banner.getByRole("button", { name: "Essential cookies only" }).click();
    await expect(banner).not.toBeVisible();
    await page.reload();
    await expect(banner).not.toBeVisible();
  });

  test("starts keyboard navigation with the skip link", async ({ page }) => {
    await visit(page, "/");
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  });

  test("publishes sitemap and robots with drafts excluded", async ({ request }) => {
    const sitemap = await request.get("/sitemap.xml");
    expect(sitemap.ok()).toBeTruthy();
    const sitemapBody = await sitemap.text();
    expect(sitemapBody).toContain("/templates/baby-first-year");
    expect(sitemapBody).not.toContain("/legal/");

    const robots = await request.get("/robots.txt");
    expect(robots.ok()).toBeTruthy();
    expect(await robots.text()).toContain("Disallow: /legal");
  });

  test("keeps the layout inside 360, 768 and 1280 px", async ({ page }) => {
    for (const path of ["/", "/templates/baby-first-year", "/faq", "/about"]) {
      await visit(page, path);
      for (const width of [360, 768, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await expectNoHorizontalOverflow(page);
      }
    }
  });

  test("renders Amharic with the Ethiopic fallback font loaded", async ({ page }) => {
    await visit(page, "/about");
    const sample = page.locator("[lang='am']");
    await sample.scrollIntoViewIfNeeded();
    await expect(sample).toContainText("እንኳን ደህና መጡ");

    const font = await sample.evaluate(async (element) => {
      await document.fonts.ready;
      const family = getComputedStyle(document.documentElement)
        .getPropertyValue("--font-noto-serif-ethiopic")
        .split(",")[0]
        .trim();
      const loaded = await document.fonts.load(`3rem ${family}`, element.textContent ?? "");
      return { family, loaded: loaded.length, check: document.fonts.check(`3rem ${family}`) };
    });

    expect(font.family).not.toBe("");
    expect(font.loaded).toBeGreaterThan(0);
    expect(font.check).toBe(true);
  });
});
