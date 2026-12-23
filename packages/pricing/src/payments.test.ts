import { describe, expect, it } from "vitest";

import {
  createPaymentProvider,
  ManualPaymentError,
  ManualPaymentProvider,
  type ManualReceiptInput,
} from "./payments";

const baseReceipt: ManualReceiptInput = {
  orderId: "order-1",
  orderTotalMinor: 200_000,
  currency: "ETB",
  currentStatus: "awaiting_deposit",
  kind: "deposit",
  amountMinor: 150_000,
  method: "bank_transfer",
  reference: "CBE-123",
  receivedAt: new Date("2026-11-30T10:00:00.000Z"),
  recordedByUserId: "admin-1",
};

describe("ManualPaymentProvider", () => {
  const provider = new ManualPaymentProvider();

  it("exposes manual-only capabilities", () => {
    expect(provider.id).toBe("manual");
    expect(provider.capabilities).toEqual({
      manualReceipts: true,
      webhooks: false,
      refunds: false,
    });
  });

  it("records a 75% deposit and advances the order", () => {
    const receipt = provider.recordReceipt({ ...baseReceipt, note: "  Deposit at studio  " });

    expect(receipt).toMatchObject({
      orderId: "order-1",
      kind: "deposit",
      amountMinor: 150_000,
      currency: "ETB",
      method: "bank_transfer",
      reference: "CBE-123",
      note: "Deposit at studio",
      receivedAt: "2026-11-30T10:00:00.000Z",
      recordedByUserId: "admin-1",
      nextStatus: "deposit_paid",
    });
  });

  it("records the 25% balance and advances the order", () => {
    const receipt = provider.recordReceipt({
      ...baseReceipt,
      kind: "balance",
      currentStatus: "awaiting_balance",
      amountMinor: 50_000,
      method: "cash",
      reference: "RECEIPT-9",
    });

    expect(receipt.nextStatus).toBe("balance_paid");
    expect(receipt.note).toBeUndefined();
  });

  it("rejects the wrong amount for the deposit or balance", () => {
    expect(() => provider.recordReceipt({ ...baseReceipt, amountMinor: 100_000 })).toThrow(
      ManualPaymentError,
    );
    expect(() =>
      provider.recordReceipt({
        ...baseReceipt,
        kind: "balance",
        currentStatus: "awaiting_balance",
        amountMinor: 150_000,
      }),
    ).toThrow(ManualPaymentError);
  });

  it("rejects invalid transitions", () => {
    expect(() => provider.recordReceipt({ ...baseReceipt, currentStatus: "deposit_paid" })).toThrow(
      ManualPaymentError,
    );
    expect(() =>
      provider.recordReceipt({
        ...baseReceipt,
        kind: "balance",
        currentStatus: "awaiting_deposit",
        amountMinor: 50_000,
      }),
    ).toThrow(ManualPaymentError);
  });

  it("rejects zero amounts and missing references", () => {
    expect(() => provider.recordReceipt({ ...baseReceipt, amountMinor: 0 })).toThrow(
      ManualPaymentError,
    );
    expect(() => provider.recordReceipt({ ...baseReceipt, reference: "  " })).toThrow(
      ManualPaymentError,
    );
  });

  it("rejects unknown payment providers at the factory boundary", () => {
    expect(createPaymentProvider("manual")).toBeInstanceOf(ManualPaymentProvider);
    expect(() => createPaymentProvider("stripe" as never)).toThrow(
      "Unsupported payment provider: stripe",
    );
  });

  it("does not pretend to support provider operations", async () => {
    await expect(
      provider.createIntent({
        orderId: "order-1",
        amountMinor: 100,
        currency: "ETB",
        idempotencyKey: "key",
      }),
    ).rejects.toMatchObject({ code: "unsupported_operation" });
    await expect(provider.verifyWebhook("{}", "sig")).rejects.toMatchObject({
      code: "unsupported_operation",
    });
    await expect(
      provider.refund({ paymentId: "pay-1", amountMinor: 100, reason: "test" }),
    ).rejects.toMatchObject({ code: "unsupported_operation" });
  });
});

describe("createPaymentProvider", () => {
  it("creates the manual adapter only", () => {
    expect(createPaymentProvider("manual")).toBeInstanceOf(ManualPaymentProvider);
  });
});
