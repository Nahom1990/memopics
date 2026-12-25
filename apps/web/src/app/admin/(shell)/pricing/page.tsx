import { AdminNotice } from "@/components/admin/admin-ui";
import { PricingAdmin, type PricingOverview } from "@/components/admin/pricing-admin";
import { adminApi } from "@/lib/admin-api";
import { requireStaffShell } from "@/lib/admin-session";

export default async function AdminPricingPage() {
  await requireStaffShell();
  const result = await adminApi<PricingOverview>("/v1/admin/pricing");
  if (!result.ok || !result.data) {
    return (
      <AdminNotice tone="error">
        {result.detail ?? "The pricing workspace could not be loaded."}
      </AdminNotice>
    );
  }
  return <PricingAdmin initial={result.data} />;
}
