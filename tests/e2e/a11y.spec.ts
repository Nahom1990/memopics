import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const pages = ["/", "/templates/baby-first-year", "/faq", "/about", "/legal/privacy"];

test.describe("Accessibility", () => {
  for (const path of pages) {
    test(`has no serious or critical axe violations on ${path}`, async ({ page }) => {
      await page.addInitScript(() => localStorage.setItem("luma.cookie-consent", "essential"));
      await page.goto(path, { waitUntil: "networkidle" });

      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
        .analyze();

      const blocking = results.violations.filter(
        (violation) => violation.impact === "serious" || violation.impact === "critical",
      );
      expect(blocking, JSON.stringify(blocking, null, 2)).toEqual([]);
    });
  }
});
