import type { PriceList, QuoteLine } from "@photobook/pricing";

import { publicEnv } from "@/env.public";
import { browserApi } from "./api-client";
import { problemMessage } from "./project-client";

export type OrderStatus =
  "awaiting_payment" | "payment_received" | "in_progress" | "ready" | "completed" | "cancelled";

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

export interface BankAccount {
  id: string;
  bankName: string;
  accountName: string;
  accountNumber: string;
  branch: string;
  instructions: string;
  active: boolean;
  sortOrder: number;
}

export interface OrderTimelineItem {
  id: string;
  status: OrderStatus;
  createdAt: string;
  message: string | null;
  productionStage: string | null;
}

export interface OrderSummary {
  id: string;
  code: string;
  projectId: string | null;
  projectTitle: string;
  thumbnailUrl: string | null;
  status: OrderStatus;
  productionStage: string | null;
  createdAt: string;
  updatedAt: string;
  currency: string;
  totalMinor: number;
  copies: number;
  paymentSummary: PaymentSummary;
}

export interface OrderDetail extends OrderSummary {
  revision: number;
  priceListVersionId: string | null;
  priceListVersion: number;
  depositPercent: number;
  balancePercent: number;
  subtotalMinor: number;
  roundingMinor: number;
  depositMinor: number;
  balanceMinor: number;
  quoteLines: QuoteLine[];
  selections: {
    paperKey: string;
    bindingVariantKey: string;
    coverVariantKey: string;
    premiumBoard: boolean;
    extras: string[];
    copies: number;
  };
  acknowledgedWarnings: Array<{ id: string; code: string; message: string }>;
  contact: {
    fullName: string;
    phone: string;
    email: string | null;
    note: string;
    deliveryPreference: "pickup" | "delivery";
  };
  timeline: OrderTimelineItem[];
  bankAccounts: BankAccount[];
  pendingPaymentReport: boolean;
  preview: {
    document: Record<string, unknown>;
    revision: number;
    photos: Array<{ id: string; url: string }>;
  } | null;
}

export interface TrackedOrder {
  code: string;
  status: OrderStatus;
  productionStage: string | null;
  firstNameInitial: string;
  createdAt: string;
  currency: string;
  totalMinor: number;
  paymentSummary: PaymentSummary;
  timeline: OrderTimelineItem[];
  bankAccounts: BankAccount[];
  pendingPaymentReport: boolean;
}

export interface OrderConfig {
  defaultPhoneCountry: string;
  maxCopies: number;
  orderPrefix: string;
  consent: {
    textVersion: string;
    privacyPageVersion: string;
    consentText: string;
    privacyUrl: string;
  };
  lastContact: {
    fullName: string;
    phone: string;
    email: string | null;
    deliveryPreference: "pickup" | "delivery";
  } | null;
}

function apiUrl(path: string): string {
  return `${publicEnv.NEXT_PUBLIC_API_URL.replace(/\/$/, "")}${path}`;
}

async function jsonRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(apiUrl(path), {
    credentials: "include",
    ...init,
    headers: {
      accept: "application/json",
      ...(init?.body ? { "content-type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
  });
  const body = (await response.json().catch(() => null)) as T | ProblemBody | null;
  if (!response.ok) {
    const error = new Error(
      problemMessage(body, "Something went wrong. Please try again."),
    ) as Error & {
      status?: number;
      body?: unknown;
    };
    error.status = response.status;
    error.body = body;
    throw error;
  }
  return body as T;
}

interface ProblemBody {
  detail?: string;
  title?: string;
}

export async function fetchOrderConfig(): Promise<OrderConfig> {
  return jsonRequest<OrderConfig>("/v1/orders/config");
}

export async function fetchActivePricing(): Promise<{
  list: { key: string; name: string };
  version: { id: string; version: number };
  document: PriceList;
  bankAccounts: BankAccount[];
}> {
  const { data, response } = await browserApi.GET("/v1/pricing/active");
  if (!response.ok || !data) throw new Error("Could not load current prices.");
  return data as unknown as Awaited<ReturnType<typeof fetchActivePricing>>;
}

export async function placeOrder(input: unknown, idempotencyKey: string): Promise<OrderDetail> {
  const result = await jsonRequest<{ order: OrderDetail }>("/v1/orders", {
    method: "POST",
    headers: { "Idempotency-Key": idempotencyKey },
    body: JSON.stringify(input),
  });
  return result.order;
}

export async function fetchOrder(code: string): Promise<OrderDetail> {
  const result = await jsonRequest<{ order: OrderDetail }>(
    `/v1/orders/${encodeURIComponent(code)}`,
  );
  return result.order;
}

export async function listOrders(): Promise<OrderSummary[]> {
  const result = await jsonRequest<{ items: OrderSummary[] }>("/v1/orders");
  return result.items;
}

export async function cancelOrder(code: string, reason?: string): Promise<OrderDetail> {
  const result = await jsonRequest<{ order: OrderDetail }>(
    `/v1/orders/${encodeURIComponent(code)}/cancel`,
    { method: "POST", body: JSON.stringify(reason ? { reason } : {}) },
  );
  return result.order;
}

export async function reportPayment(
  code: string,
  input: { bankName: string; reference: string; phone?: string },
): Promise<{ id: string; status: "pending" }> {
  return jsonRequest(`/v1/orders/${encodeURIComponent(code)}/payment-report`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function trackOrder(input: { code: string; phone: string }): Promise<TrackedOrder> {
  const result = await jsonRequest<{ order: TrackedOrder }>("/v1/orders/track", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return result.order;
}

export async function duplicateProject(projectId: string): Promise<{ id: string }> {
  return jsonRequest<{ id: string }>(`/v1/projects/${projectId}/duplicate`, { method: "POST" });
}

export function formatMinor(minor: number, currency = "ETB"): string {
  return `${(minor / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
}
