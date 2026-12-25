import { AdminNotice } from "@/components/admin/admin-ui";
import {
  PaymentSettingsAdmin,
  type PaymentBankAccount,
} from "@/components/admin/payment-settings-admin";
import { adminApi } from "@/lib/admin-api";
import { requireAdminShell } from "@/lib/admin-session";

export default async function AdminPaymentSettingsPage() {
  await requireAdminShell();
  const result = await adminApi<{ items: PaymentBankAccount[] }>("/v1/admin/payment/bank-accounts");
  if (!result.ok || !result.data) {
    return (
      <AdminNotice tone="error">
        {result.detail ?? "Payment settings could not be loaded."}
      </AdminNotice>
    );
  }
  return <PaymentSettingsAdmin initial={result.data.items} />;
}
