import {
  PrintEquipmentAdmin,
  type PrintCatalogSnapshot,
} from "@/components/admin/print-catalog-admin";
import { AdminNotice } from "@/components/admin/admin-ui";
import { adminApi } from "@/lib/admin-api";
import { requireAdminShell } from "@/lib/admin-session";

export default async function AdminPrintEquipmentPage() {
  await requireAdminShell();
  const result = await adminApi<PrintCatalogSnapshot>("/v1/admin/print/catalog");
  if (!result.ok || !result.data) {
    return (
      <AdminNotice tone="error">
        {result.detail ?? "Could not load the equipment registry."}
      </AdminNotice>
    );
  }
  return <PrintEquipmentAdmin initial={result.data} />;
}
