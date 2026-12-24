import { z } from "zod";

export const orderStatuses = [
  "awaiting_payment",
  "payment_received",
  "in_progress",
  "ready",
  "completed",
  "cancelled",
] as const;
export type OrderStatus = (typeof orderStatuses)[number];

export const productionStages = ["Design check", "Printing", "Binding", "Finishing"] as const;
export type ProductionStage = (typeof productionStages)[number];

export const orderStatusSchema = z.enum(orderStatuses);
export const productionStageSchema = z.enum(productionStages);

const allowed: Record<OrderStatus, readonly OrderStatus[]> = {
  awaiting_payment: ["payment_received", "cancelled"],
  payment_received: ["in_progress", "cancelled"],
  in_progress: ["ready", "payment_received", "cancelled"],
  ready: ["completed", "in_progress"],
  completed: [],
  cancelled: [],
};

export function isTerminalStatus(status: OrderStatus): boolean {
  return status === "completed" || status === "cancelled";
}

export function allowedNextStatuses(from: OrderStatus): readonly OrderStatus[] {
  return allowed[from];
}

export interface TransitionCheck {
  allowed: boolean;
  reason?: string;
}

/** Admin-only reopen from terminal states; customer cannot use it. */
export const reopenTargets: Partial<Record<OrderStatus, OrderStatus>> = {
  completed: "in_progress",
  cancelled: "awaiting_payment",
};

export function checkTransition(input: {
  from: OrderStatus;
  to: OrderStatus;
  reopen?: boolean;
  reason?: string | null | undefined;
}): TransitionCheck {
  if (input.from === input.to)
    return { allowed: false, reason: "The order is already in that status." };
  if (isTerminalStatus(input.from)) {
    if (!input.reopen) {
      return {
        allowed: false,
        reason: "Completed and cancelled orders can only be reopened by an admin.",
      };
    }
    if (!input.reason?.trim()) {
      return { allowed: false, reason: "A reason is required to reopen a closed order." };
    }
    if (reopenTargets[input.from] !== input.to) {
      return {
        allowed: false,
        reason: `A ${input.from.replaceAll("_", " ")} order can only reopen to its active state.`,
      };
    }
    return { allowed: true };
  }
  if (!allowed[input.from].includes(input.to)) {
    return {
      allowed: false,
      reason: `An order cannot move from ${input.from.replaceAll("_", " ")} to ${input.to.replaceAll("_", " ")}.`,
    };
  }
  const needsReason =
    input.to === "cancelled" ||
    (input.from === "in_progress" && input.to === "payment_received") ||
    (input.from === "ready" && input.to === "in_progress");
  if (needsReason && !input.reason?.trim()) {
    return { allowed: false, reason: "A reason is required for this status change." };
  }
  return { allowed: true };
}

export interface PaymentRowLike {
  kind: "payment" | "refund";
  amountMinor: number;
  voidedAt?: Date | null;
}

export interface PaymentSummary {
  totalMinor: number;
  depositMinor: number;
  balanceMinor: number;
  paidMinor: number;
  refundedMinor: number;
  netPaidMinor: number;
  amountDueNowMinor: number;
  paymentState: "unpaid" | "partially_paid" | "paid";
  canStartProduction: boolean;
}

export function paymentSummary(input: {
  totalMinor: number;
  depositPercent: number;
  payments: readonly PaymentRowLike[];
  requireFullPaymentBeforeProduction?: boolean;
}): PaymentSummary {
  if (!Number.isSafeInteger(input.totalMinor) || input.totalMinor < 0) {
    throw new Error("Total must be a non-negative integer in minor units.");
  }
  if (
    !Number.isInteger(input.depositPercent) ||
    input.depositPercent < 0 ||
    input.depositPercent > 100
  ) {
    throw new Error("Deposit percentage must be an integer from 0 to 100.");
  }
  const depositMinor = Math.floor((input.totalMinor * input.depositPercent) / 100);
  const balanceMinor = input.totalMinor - depositMinor;
  let paid = 0;
  let refunded = 0;
  for (const row of input.payments) {
    if (row.voidedAt) continue;
    if (!Number.isSafeInteger(row.amountMinor) || row.amountMinor < 0)
      throw new Error("Payment amounts must be safe non-negative integers.");
    if (row.kind === "payment") paid += row.amountMinor;
    else refunded += row.amountMinor;
  }
  if (!Number.isSafeInteger(paid) || !Number.isSafeInteger(refunded))
    throw new Error("Payment totals overflowed.");
  const netPaid = Math.max(0, paid - refunded);
  const remaining = Math.max(0, input.totalMinor - netPaid);
  const paymentState = netPaid <= 0 ? "unpaid" : remaining > 0 ? "partially_paid" : "paid";
  const target = input.requireFullPaymentBeforeProduction ? input.totalMinor : depositMinor;
  return {
    totalMinor: input.totalMinor,
    depositMinor,
    balanceMinor,
    paidMinor: paid,
    refundedMinor: refunded,
    netPaidMinor: netPaid,
    amountDueNowMinor:
      netPaid >= depositMinor && depositMinor < input.totalMinor
        ? remaining
        : Math.max(0, Math.min(target, input.totalMinor) - netPaid),
    paymentState,
    canStartProduction: netPaid >= target,
  };
}

export function refundableMinor(input: {
  totalMinor: number;
  paymentRows: readonly PaymentRowLike[];
}): number {
  let net = 0;
  for (const row of input.paymentRows) {
    if (row.voidedAt) continue;
    net += row.kind === "payment" ? row.amountMinor : -row.amountMinor;
  }
  return Math.max(0, Math.min(input.totalMinor, net));
}
