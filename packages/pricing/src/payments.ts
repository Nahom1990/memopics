import { splitDepositAndBalance } from "./money";

export type PaymentProviderId = "manual";

export type ManualPaymentMethod = "cash" | "bank_transfer" | "mobile_money" | "other";

export type ManualPaymentKind = "deposit" | "balance";

export type OrderPaymentStatus =
  "awaiting_deposit" | "deposit_paid" | "awaiting_balance" | "balance_paid";

export interface PaymentProviderCapabilities {
  manualReceipts: boolean;
  webhooks: boolean;
  refunds: boolean;
}

export interface PaymentIntentInput {
  orderId: string;
  amountMinor: number;
  currency: string;
  idempotencyKey: string;
}

export interface PaymentIntent {
  id: string;
  orderId: string;
  amountMinor: number;
  currency: string;
  status: "requires_action" | "succeeded" | "failed";
}

export interface RefundInput {
  paymentId: string;
  amountMinor: number;
  reason: string;
}

export interface PaymentProvider {
  readonly id: PaymentProviderId;
  readonly capabilities: PaymentProviderCapabilities;
  createIntent(input: PaymentIntentInput): Promise<PaymentIntent>;
  verifyWebhook(payload: string, signature: string): Promise<never>;
  refund(input: RefundInput): Promise<never>;
}

export interface ManualReceiptInput {
  orderId: string;
  orderTotalMinor: number;
  currency: string;
  currentStatus: OrderPaymentStatus;
  kind: ManualPaymentKind;
  amountMinor: number;
  method: ManualPaymentMethod;
  /** Bank transfer reference, receipt number or other reconciliation id. */
  reference: string;
  note?: string;
  receivedAt: Date;
  recordedByUserId: string;
}

export interface ManualPaymentReceipt {
  orderId: string;
  kind: ManualPaymentKind;
  amountMinor: number;
  currency: string;
  method: ManualPaymentMethod;
  reference: string;
  note?: string;
  receivedAt: string;
  recordedByUserId: string;
  nextStatus: OrderPaymentStatus;
}

export type ManualPaymentErrorCode =
  "invalid_amount" | "invalid_transition" | "unsupported_operation";

export class ManualPaymentError extends Error {
  readonly code: ManualPaymentErrorCode;

  constructor(code: ManualPaymentErrorCode, message: string) {
    super(message);
    this.name = "ManualPaymentError";
    this.code = code;
  }
}

/**
 * Offline/manual payment adapter. An administrator records a receipt after
 * collecting money from the customer; no provider webhook or refund API exists.
 */
export class ManualPaymentProvider implements PaymentProvider {
  readonly id = "manual" as const;
  readonly capabilities: PaymentProviderCapabilities = {
    manualReceipts: true,
    webhooks: false,
    refunds: false,
  };

  async createIntent(_input: PaymentIntentInput): Promise<never> {
    throw new ManualPaymentError(
      "unsupported_operation",
      "Manual payments do not create payment-provider intents.",
    );
  }

  async verifyWebhook(_payload: string, _signature: string): Promise<never> {
    throw new ManualPaymentError(
      "unsupported_operation",
      "Manual payments do not accept provider webhooks.",
    );
  }

  async refund(_input: RefundInput): Promise<never> {
    throw new ManualPaymentError(
      "unsupported_operation",
      "Manual refunds are recorded by an administrator in a later phase.",
    );
  }

  recordReceipt(input: ManualReceiptInput): ManualPaymentReceipt {
    if (input.amountMinor <= 0 || !Number.isSafeInteger(input.amountMinor)) {
      throw new ManualPaymentError(
        "invalid_amount",
        "Receipt amount must be a positive integer in minor units.",
      );
    }
    if (input.reference.trim().length === 0) {
      throw new ManualPaymentError("invalid_amount", "A receipt reference is required.");
    }

    const split = splitDepositAndBalance(input.orderTotalMinor);
    const expectedMinor = input.kind === "deposit" ? split.depositMinor : split.balanceMinor;

    if (input.amountMinor !== expectedMinor) {
      throw new ManualPaymentError(
        "invalid_amount",
        `Expected ${expectedMinor} minor units for the ${input.kind}, received ${input.amountMinor}.`,
      );
    }

    if (input.kind === "deposit" && input.currentStatus !== "awaiting_deposit") {
      throw new ManualPaymentError(
        "invalid_transition",
        "A deposit can only be recorded while awaiting the deposit.",
      );
    }
    if (input.kind === "balance" && input.currentStatus !== "awaiting_balance") {
      throw new ManualPaymentError(
        "invalid_transition",
        "A balance can only be recorded while awaiting the balance.",
      );
    }

    const receipt: ManualPaymentReceipt = {
      orderId: input.orderId,
      kind: input.kind,
      amountMinor: input.amountMinor,
      currency: input.currency,
      method: input.method,
      reference: input.reference.trim(),
      receivedAt: input.receivedAt.toISOString(),
      recordedByUserId: input.recordedByUserId,
      nextStatus: input.kind === "deposit" ? "deposit_paid" : "balance_paid",
    };

    if (input.note !== undefined) {
      receipt.note = input.note.trim();
    }

    return receipt;
  }
}

export function createPaymentProvider(provider: PaymentProviderId): PaymentProvider {
  switch (provider) {
    case "manual":
      return new ManualPaymentProvider();
    default: {
      const exhaustive: never = provider;
      throw new Error(`Unsupported payment provider: ${String(exhaustive)}`);
    }
  }
}
