import { describe, expect, it, vi } from "vitest";

import { ETB, formatMoney, MoneyError, parseMoneyToMinor, splitDepositAndBalance } from "./money";

describe("formatMoney", () => {
  it("formats ETB minor units with the en-ET locale", () => {
    const formatted = formatMoney(189_900, ETB);
    expect(formatted).toContain("1,899.00");
    expect(formatted).toContain("ETB");
  });

  it("falls back to two fraction digits when Intl omits the option", () => {
    const Real = Intl.NumberFormat;
    let calls = 0;
    const spy = vi.spyOn(Intl, "NumberFormat").mockImplementation(function (
      locale?: Intl.LocalesArgument,
      options?: Intl.NumberFormatOptions,
    ) {
      calls += 1;
      if (calls === 1) {
        return {
          resolvedOptions: () => ({ maximumFractionDigits: undefined }),
        } as unknown as Intl.NumberFormat;
      }
      return new Real(locale, options);
    } as never);
    try {
      expect(formatMoney(1234, ETB)).toContain("12.34");
    } finally {
      spy.mockRestore();
    }
  });

  it("rejects non-integer minor units", () => {
    expect(() => formatMoney(12.5)).toThrow(MoneyError);
    expect(() => formatMoney(Number.MAX_SAFE_INTEGER + 1)).toThrow(MoneyError);
  });
});

describe("parseMoneyToMinor", () => {
  it("parses whole and decimal ETB amounts", () => {
    expect(parseMoneyToMinor("1899")).toBe(189_900);
    expect(parseMoneyToMinor("1899.5")).toBe(189_950);
    expect(parseMoneyToMinor("0.01")).toBe(1);
  });

  it("rejects malformed or over-precise amounts", () => {
    expect(() => parseMoneyToMinor("")).toThrow(MoneyError);
    expect(() => parseMoneyToMinor("-1")).toThrow(MoneyError);
    expect(() => parseMoneyToMinor("1.234")).toThrow(MoneyError);
    expect(() => parseMoneyToMinor("1,899")).toThrow(MoneyError);
  });
});

describe("splitDepositAndBalance", () => {
  it("splits 75/25 and preserves the total", () => {
    expect(splitDepositAndBalance(200_000)).toEqual({
      totalMinor: 200_000,
      depositMinor: 150_000,
      balanceMinor: 50_000,
    });
  });

  it("puts rounding remainder in the balance", () => {
    expect(splitDepositAndBalance(101)).toEqual({
      totalMinor: 101,
      depositMinor: 75,
      balanceMinor: 26,
    });
  });

  it("rejects negative totals", () => {
    expect(() => splitDepositAndBalance(-1)).toThrow(MoneyError);
  });
});
