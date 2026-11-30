import { describe, expect, it } from "vitest";

import { createAnalyticsProvider, NoopAnalyticsProvider, shouldTrack } from "./analytics";

const consent = { analytics: true, marketing: false };

describe("analytics provider", () => {
  it("is disabled by default", () => {
    const provider = createAnalyticsProvider("none");
    expect(provider).toBeInstanceOf(NoopAnalyticsProvider);
    expect(provider.enabled).toBe(false);
    expect(() => provider.track({ name: "page_view" }, consent)).not.toThrow();
    expect(() => provider.pageView("/", consent)).not.toThrow();
  });

  it("keeps Cloudflare behind a disabled placeholder", () => {
    const provider = createAnalyticsProvider("cloudflare");
    expect(provider.id).toBe("none");
    expect(provider.enabled).toBe(false);
  });

  it("only tracks when analytics consent is explicit", () => {
    expect(shouldTrack({ analytics: true, marketing: false })).toBe(true);
    expect(shouldTrack({ analytics: false, marketing: true })).toBe(false);
  });
});
