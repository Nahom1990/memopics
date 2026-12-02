import { expect, test } from "@playwright/test";

const pages = [
  { path: "/", name: "home" },
  { path: "/templates/baby-first-year", name: "template-detail" },
  { path: "/faq", name: "faq" },
  { path: "/about", name: "about" },
];

for (const { path, name } of pages) {
  test(`visual regression: ${name}`, async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("luma.cookie-consent", "essential"));
    await page.goto(path);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForLoadState("networkidle");

    await expect(page).toHaveScreenshot(`${name}.png`, {
      fullPage: false,
      animations: "disabled",
    });
  });
}
