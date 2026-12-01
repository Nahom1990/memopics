import { describe, expect, it } from "vitest";

import { siteConfig } from "./site";

describe("siteConfig", () => {
  it("uses the configured Luma defaults", () => {
    expect(siteConfig.name).toBe("Luma");
    expect(siteConfig.primarySlogan).toBe("Life, in pages.");
    expect(siteConfig.url).toMatch(/^https?:\/\//);
    expect(siteConfig.apiUrl).toMatch(/^https?:\/\//);
    expect(siteConfig.currency).toBe("ETB");
    expect(siteConfig.locale).toBe("en-ET");
  });

  it("does not invent contact details", () => {
    expect(siteConfig.contactEmail).toBeUndefined();
  });

  it("hides empty social links", () => {
    expect(siteConfig.socials.every((social) => social.href.length > 0)).toBe(true);
  });
});
