"use client";

import { Button, Card } from "@photobook/ui";
import { useState } from "react";

import { publicEnv } from "@/env.public";

import { AdminNotice, AdminPageHeader } from "./admin-ui";

export interface PaymentBankAccount {
  id: string;
  bankName: string;
  accountName: string;
  accountNumber: string;
  branch: string;
  instructions: string;
  active: boolean;
  sortOrder: number;
  createdAt?: string;
  updatedAt?: string;
}

interface BankAccountDraft {
  bankName: string;
  accountName: string;
  accountNumber: string;
  branch: string;
  instructions: string;
  active: boolean;
  sortOrder: number;
}

const EMPTY_ACCOUNT: BankAccountDraft = {
  bankName: "",
  accountName: "",
  accountNumber: "",
  branch: "",
  instructions: "",
  active: true,
  sortOrder: 0,
};

const BOX = "min-h-10 w-full rounded-md border border-line bg-white px-2.5 text-sm text-ink-950";
const LABEL = "grid gap-1 text-xs font-semibold text-ink-700";

const apiBase = () => publicEnv.NEXT_PUBLIC_API_URL.replace(/\/$/, "");

async function requestJson<T>(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T> {
  const response = await fetch(`${apiBase()}${path}`, {
    method: init.method ?? "GET",
    credentials: "include",
    headers: init.body === undefined ? {} : { "content-type": "application/json" },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });
  const payload = (await response.json().catch(() => null)) as
    { detail?: string; title?: string; issues?: Array<{ message?: string }> } | T | null;
  if (!response.ok) {
    const problem = payload as { detail?: string; title?: string } | null;
    throw new Error(problem?.detail ?? problem?.title ?? `Request failed (${response.status}).`);
  }
  return payload as T;
}

function draftFromAccount(account: PaymentBankAccount): BankAccountDraft {
  return {
    bankName: account.bankName,
    accountName: account.accountName,
    accountNumber: account.accountNumber,
    branch: account.branch,
    instructions: account.instructions,
    active: account.active,
    sortOrder: account.sortOrder,
  };
}

function AccountFields({
  prefix,
  value,
  onChange,
  disabled,
}: {
  prefix: string;
  value: BankAccountDraft;
  onChange: (next: BankAccountDraft) => void;
  disabled: boolean;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className={LABEL}>
        <span>Bank or mobile-money name</span>
        <input
          className={BOX}
          aria-label={`${prefix} bank or mobile-money name`}
          value={value.bankName}
          disabled={disabled}
          required
          onChange={(event) => onChange({ ...value, bankName: event.target.value })}
        />
      </label>
      <label className={LABEL}>
        <span>Account name</span>
        <input
          className={BOX}
          aria-label={`${prefix} account name`}
          value={value.accountName}
          disabled={disabled}
          required
          onChange={(event) => onChange({ ...value, accountName: event.target.value })}
        />
      </label>
      <label className={LABEL}>
        <span>Account number</span>
        <input
          className={BOX}
          aria-label={`${prefix} account number`}
          value={value.accountNumber}
          disabled={disabled}
          required
          onChange={(event) => onChange({ ...value, accountNumber: event.target.value })}
        />
      </label>
      <label className={LABEL}>
        <span>Branch</span>
        <input
          className={BOX}
          aria-label={`${prefix} branch`}
          value={value.branch}
          disabled={disabled}
          onChange={(event) => onChange({ ...value, branch: event.target.value })}
        />
      </label>
      <label className={`${LABEL} sm:col-span-2`}>
        <span>Payment instructions</span>
        <textarea
          className={`${BOX} min-h-20 py-2`}
          aria-label={`${prefix} payment instructions`}
          value={value.instructions}
          disabled={disabled}
          onChange={(event) => onChange({ ...value, instructions: event.target.value })}
        />
      </label>
      <label className={LABEL}>
        <span>Sort order</span>
        <input
          className={BOX}
          type="number"
          min={0}
          max={10000}
          aria-label={`${prefix} sort order`}
          value={value.sortOrder}
          disabled={disabled}
          onChange={(event) =>
            onChange({ ...value, sortOrder: Math.max(0, Number(event.target.value) || 0) })
          }
        />
      </label>
      <label className="flex min-h-11 items-center gap-2 self-end text-sm font-medium text-ink-800">
        <input
          type="checkbox"
          aria-label={`${prefix} active`}
          checked={value.active}
          disabled={disabled}
          onChange={(event) => onChange({ ...value, active: event.target.checked })}
        />
        Show on checkout and tracking
      </label>
    </div>
  );
}

export function PaymentSettingsAdmin({ initial }: { initial: PaymentBankAccount[] }) {
  const [accounts, setAccounts] = useState(initial);
  const [drafts, setDrafts] = useState<Record<string, BankAccountDraft>>(() =>
    Object.fromEntries(initial.map((account) => [account.id, draftFromAccount(account)])),
  );
  const [newAccount, setNewAccount] = useState<BankAccountDraft>(EMPTY_ACCOUNT);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function refresh() {
    const next = await requestJson<{ items: PaymentBankAccount[] }>(
      "/v1/admin/payment/bank-accounts",
    );
    setAccounts(next.items);
    setDrafts(
      Object.fromEntries(next.items.map((account) => [account.id, draftFromAccount(account)])),
    );
  }

  async function run(action: () => Promise<void>, success: string) {
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      await action();
      await refresh();
      setMessage(success);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  function addAccount() {
    const payload = { ...newAccount };
    void run(async () => {
      await requestJson<PaymentBankAccount>("/v1/admin/payment/bank-accounts", {
        method: "POST",
        body: payload,
      });
      setNewAccount(EMPTY_ACCOUNT);
    }, "Bank account added. It is visible to customers only while active.");
  }

  function saveAccount(account: PaymentBankAccount) {
    const payload = drafts[account.id] ?? draftFromAccount(account);
    void run(
      async () => {
        await requestJson<PaymentBankAccount>(`/v1/admin/payment/bank-accounts/${account.id}`, {
          method: "PATCH",
          body: payload,
        });
      },
      `Saved ${payload.bankName || "the bank account"}.`,
    );
  }

  function deleteAccount(account: PaymentBankAccount) {
    void run(async () => {
      await requestJson<{ deleted: boolean }>(`/v1/admin/payment/bank-accounts/${account.id}`, {
        method: "DELETE",
      });
    }, `Deleted ${account.bankName}.`);
  }

  const hasPlaceholders = accounts.some(
    (account) =>
      account.bankName.toLowerCase().includes("example") ||
      account.instructions.toLowerCase().includes("example"),
  );

  return (
    <div className="space-y-7">
      <AdminPageHeader
        eyebrow="Admin → Settings → Payment settings"
        title="Manual payment accounts"
        description="Customers pay by bank transfer or mobile money and an admin records the receipt. Active accounts are published with the price list for checkout and tracking."
        actions={
          <a
            className="inline-flex min-h-11 items-center rounded-md border border-line bg-surface-raised px-4 text-sm font-semibold text-ink-900 hover:border-brand-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
            href="/admin/pricing"
          >
            Back to pricing
          </a>
        }
      />
      {error ? <AdminNotice tone="error">{error}</AdminNotice> : null}
      {message ? <AdminNotice tone="success">{message}</AdminNotice> : null}
      {hasPlaceholders ? (
        <AdminNotice tone="info">
          Seeded payment details are placeholders marked “EXAMPLE, replace”. Replace them with the
          studio’s verified accounts before launch. The launch gate blocks unreviewed setup.
        </AdminNotice>
      ) : null}

      <Card className="p-5">
        <h2 className="font-serif text-xl font-semibold text-ink-950">Add a bank account</h2>
        <p className="mt-1 text-sm text-ink-600">
          Keep instructions short and clear. Customers will see these exact details.
        </p>
        <form
          className="mt-4 grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            addAccount();
          }}
        >
          <AccountFields
            prefix="New account"
            value={newAccount}
            onChange={setNewAccount}
            disabled={busy}
          />
          <div>
            <Button type="submit" disabled={busy}>
              {busy ? "Saving…" : "Add bank account"}
            </Button>
          </div>
        </form>
      </Card>

      <section aria-labelledby="bank-accounts-heading" className="space-y-4">
        <div>
          <h2 id="bank-accounts-heading" className="font-serif text-2xl font-semibold text-ink-950">
            Configured accounts ({accounts.length})
          </h2>
          <p className="mt-1 text-sm text-ink-600">
            Inactive accounts stay here for reference but are hidden from the public price list.
          </p>
        </div>
        {accounts.length === 0 ? (
          <Card className="p-5">
            <p className="text-sm text-ink-600">
              No payment accounts yet. Add at least one before customers can pay.
            </p>
          </Card>
        ) : (
          accounts.map((account, index) => {
            const draft = drafts[account.id] ?? draftFromAccount(account);
            return (
              <Card key={account.id} className="p-5">
                <form
                  className="grid gap-4"
                  onSubmit={(event) => {
                    event.preventDefault();
                    saveAccount(account);
                  }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-serif text-lg font-semibold text-ink-950">
                      {account.bankName}
                    </h3>
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                        account.active
                          ? "bg-green-100 text-green-900"
                          : "bg-stone-200 text-stone-700"
                      }`}
                    >
                      {account.active ? "Visible to customers" : "Hidden"}
                    </span>
                  </div>
                  <AccountFields
                    prefix={`Account ${index + 1}`}
                    value={draft}
                    onChange={(next) =>
                      setDrafts((current) => ({ ...current, [account.id]: next }))
                    }
                    disabled={busy}
                  />
                  <div className="flex flex-wrap gap-2">
                    <Button type="submit" disabled={busy}>
                      Save account
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={busy}
                      onClick={() => deleteAccount(account)}
                    >
                      Delete account
                    </Button>
                  </div>
                </form>
              </Card>
            );
          })
        )}
      </section>
    </div>
  );
}
