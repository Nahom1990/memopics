import { afterEach, describe, expect, it, vi } from "vitest";

import { fetchQuote } from "./pricing-client";

const quotePayload = {
  currency: "ETB",
  locale: "en-ET",
  pageCount: 30,
  sheets: 15,
  lines: [],
  subtotalMinor: 100_000,
  roundingMinor: 0,
  totalMinor: 100_000,
  depositMinor: 75_000,
  balanceMinor: 25_000,
  selections: {
    paperKey: "glossy",
    bindingVariantKey: "classic-hardcover",
    coverVariantKey: "photo-wrap",
    premiumBoard: false,
    extras: [],
  },
  warnings: [],
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("fetchQuote", () => {
  it("posts the requested configuration to the public quote endpoint", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify(quotePayload), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();

    const result = await fetchQuote(
      {
        pageCount: 30,
        size: "a4",
        binding: "hardcover",
        cover: "photo-wrap",
        paperKey: "glossy",
        premiumBoard: true,
        extras: ["ribbon"],
      },
      { signal: controller.signal },
    );

    expect(result.totalMinor).toBe(100_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/\/v1\/quotes$/);
    expect(init.method).toBe("POST");
    expect(init.signal).toBe(controller.signal);
    expect(JSON.parse(String(init.body))).toEqual({
      pageCount: 30,
      size: "a4",
      binding: "hardcover",
      cover: "photo-wrap",
      paperKey: "glossy",
      premiumBoard: true,
      extras: ["ribbon"],
    });
  });

  it("surfaces issue, detail and fallback status messages for quote errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              detail: "Combination is not offerable.",
              issues: [{ message: "A4 is not printable on current equipment." }],
            }),
            { status: 422, headers: { "content-type": "application/json" } },
          ),
      ),
    );
    await expect(
      fetchQuote({ pageCount: 30, size: "a4", binding: "hardcover", cover: "photo-wrap" }),
    ).rejects.toThrow(/Combination is not offerable\..*A4 is not printable/);

    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ issues: [{ message: "Page count is invalid." }] }), {
            status: 422,
            headers: { "content-type": "application/json" },
          }),
      ),
    );
    await expect(
      fetchQuote({ pageCount: 3, size: "a4", binding: "hardcover", cover: "photo-wrap" }),
    ).rejects.toThrow("Page count is invalid.");

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("not json", { status: 503 })),
    );
    await expect(
      fetchQuote({ pageCount: 30, size: "a4", binding: "hardcover", cover: "photo-wrap" }),
    ).rejects.toThrow(/could not calculate a price right now \(503\)/i);
  });
});
