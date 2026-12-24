import { describe, expect, it } from "vitest";

import {
  checkTransition,
  CROCKFORD_ALPHABET,
  displayPhone,
  formatOrderCode,
  generateOrderCode,
  isValidOrderCode,
  normalisePhone,
  orderCodeChecksum,
  orderStatuses,
  parseOrderCode,
  paymentSummary,
  refundableMinor,
  type OrderStatus,
} from "./index";

describe("order codes", () => {
  it("uses Crockford base32, 8 payload chars (40 bits) plus a check character and does not contain I/L/O/U", () => {
    for (let i = 0; i < 100; i += 1) {
      const code = generateOrderCode();
      expect(code).toMatch(/^LUMA-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]$/);
      expect(code.replaceAll("-", "").slice(4, 12)).toHaveLength(8);
      expect(code.slice(5).replaceAll("-", "")).not.toMatch(/[ILOU]/);
      expect(isValidOrderCode(code)).toBe(true);
    }
    expect(CROCKFORD_ALPHABET).toHaveLength(32);
  });

  it("rejects invalid generated payloads and bad prefixes", () => {
    expect(() => formatOrderCode("LUMA", "SHORT")).toThrow();
    expect(() => formatOrderCode("LUMA", "IIIIIIII")).toThrow();
    expect(() => generateOrderCode({ prefix: "X" })).toThrow();
  });

  it("detects typos through the check character and parses messy input", () => {
    const code = generateOrderCode({ random: () => Buffer.alloc(16, 1) });
    const compact = code.replaceAll("-", "");
    const messy = `${compact.slice(0, 4).toLowerCase()} ${compact.slice(4, 8)}-${compact.slice(8)}`;
    expect(parseOrderCode(messy)).toBe(code);
    const tampered = `${code.slice(0, -1)}${code.endsWith("0") ? "1" : "0"}`;
    expect(() => parseOrderCode(tampered)).toThrow();
    expect(parseOrderCode("LUMA-0000-0000-" + orderCodeChecksum("00000000"))).toMatch(/^LUMA-/);
    expect(parseOrderCode(code, "luma")).toBe(code);
  });

  it("normalises ambiguous characters accepted by Crockford input", () => {
    const code = generateOrderCode();
    const noDash = code.replaceAll("-", "");
    const typo = noDash.replace("0", "O").replace("1", "I");
    expect(parseOrderCode(typo.toLowerCase())).toBe(code);
  });
});

describe("phone normalisation", () => {
  it("defaults to Ethiopia and stores E.164", () => {
    expect(normalisePhone("0911 234 567")).toBe("+251911234567");
    expect(normalisePhone("+251 91 123 4567")).toBe("+251911234567");
    expect(displayPhone("+251911234567")).toContain("+251");
  });
  it("rejects empty or clearly invalid numbers", () => {
    expect(() => normalisePhone("")).toThrow();
    expect(() => normalisePhone("123")).toThrow();
    expect(() => normalisePhone("not a phone")).toThrow();
  });
});

describe("status machine", () => {
  const allowed: Array<[OrderStatus, OrderStatus]> = [
    ["awaiting_payment", "payment_received"],
    ["awaiting_payment", "cancelled"],
    ["payment_received", "in_progress"],
    ["payment_received", "cancelled"],
    ["in_progress", "ready"],
    ["in_progress", "payment_received"],
    ["in_progress", "cancelled"],
    ["ready", "completed"],
    ["ready", "in_progress"],
  ];
  it("allows every required transition", () => {
    for (const [from, to] of allowed) {
      expect(checkTransition({ from, to, reason: "reason" }).allowed).toBe(true);
    }
  });
  it("rejects every other non-terminal transition", () => {
    for (const from of orderStatuses) {
      for (const to of orderStatuses) {
        if (from === to || allowed.some(([a, b]) => a === from && b === to)) continue;
        expect(checkTransition({ from, to, reason: "reason" }).allowed).toBe(false);
      }
    }
  });
  it("requires reasons where specified", () => {
    expect(checkTransition({ from: "payment_received", to: "cancelled" }).allowed).toBe(false);
    expect(checkTransition({ from: "in_progress", to: "payment_received" }).allowed).toBe(false);
    expect(checkTransition({ from: "ready", to: "in_progress" }).allowed).toBe(false);
  });
  it("only allows admin reopen from terminal states with a reason and target", () => {
    expect(
      checkTransition({ from: "completed", to: "in_progress", reopen: true, reason: "fix" })
        .allowed,
    ).toBe(true);
    expect(checkTransition({ from: "completed", to: "in_progress", reopen: true }).allowed).toBe(
      false,
    );
    expect(
      checkTransition({ from: "cancelled", to: "awaiting_payment", reopen: true, reason: "paid" })
        .allowed,
    ).toBe(true);
    expect(
      checkTransition({ from: "cancelled", to: "in_progress", reopen: true, reason: "x" }).allowed,
    ).toBe(false);
    expect(
      checkTransition({ from: "completed", to: "cancelled", reopen: true, reason: "x" }).allowed,
    ).toBe(false);
  });
});

describe("payment arithmetic", () => {
  const rows = [
    { kind: "payment" as const, amountMinor: 75_000 },
    { kind: "payment" as const, amountMinor: 25_000 },
    { kind: "payment" as const, amountMinor: 10_000, voidedAt: new Date() },
    { kind: "refund" as const, amountMinor: 5_000 },
  ];
  it("calculates deposit, balance, net paid and due now", () => {
    const summary = paymentSummary({ totalMinor: 100_000, depositPercent: 75, payments: rows });
    expect(summary.depositMinor).toBe(75_000);
    expect(summary.balanceMinor).toBe(25_000);
    expect(summary.paidMinor).toBe(100_000);
    expect(summary.refundedMinor).toBe(5_000);
    expect(summary.netPaidMinor).toBe(95_000);
    expect(summary.amountDueNowMinor).toBe(5_000);
    expect(summary.paymentState).toBe("partially_paid");
    expect(summary.canStartProduction).toBe(true);
  });
  it("handles unpaid, deposit paid and full payment", () => {
    expect(paymentSummary({ totalMinor: 100_000, depositPercent: 75, payments: [] })).toMatchObject(
      { amountDueNowMinor: 75_000, paymentState: "unpaid", canStartProduction: false },
    );
    expect(
      paymentSummary({
        totalMinor: 100_000,
        depositPercent: 75,
        payments: [{ kind: "payment", amountMinor: 75_000 }],
      }),
    ).toMatchObject({
      amountDueNowMinor: 25_000,
      paymentState: "partially_paid",
      canStartProduction: true,
    });
    expect(
      paymentSummary({
        totalMinor: 100_000,
        depositPercent: 100,
        payments: [{ kind: "payment", amountMinor: 100_000 }],
      }),
    ).toMatchObject({ amountDueNowMinor: 0, paymentState: "paid", canStartProduction: true });
  });
  it("requires full payment when configured and computes refundable", () => {
    expect(
      paymentSummary({
        totalMinor: 100_000,
        depositPercent: 75,
        payments: [{ kind: "payment", amountMinor: 75_000 }],
        requireFullPaymentBeforeProduction: true,
      }).canStartProduction,
    ).toBe(false);
    expect(refundableMinor({ totalMinor: 100_000, paymentRows: rows })).toBe(95_000);
    expect(() => paymentSummary({ totalMinor: -1, depositPercent: 75, payments: [] })).toThrow();
    expect(() => paymentSummary({ totalMinor: 100, depositPercent: 101, payments: [] })).toThrow();
  });
});
