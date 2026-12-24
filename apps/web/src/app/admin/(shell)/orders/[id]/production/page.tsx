import { AdminPageHeader } from "@/components/admin/admin-ui";
import { ProductionCopyClient } from "@/components/admin/orders/production-copy-client";
import { requireStaffShell } from "@/lib/admin-session";

export default async function AdminProductionCopyPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireStaffShell();
  const { id } = await params;
  return (
    <div className="space-y-5">
      <AdminPageHeader
        eyebrow="Orders · Production copy"
        title="Production working copy"
        description="Edit a separate working document without ever changing the customer's final version."
      />
      <ProductionCopyClient orderId={id} />
    </div>
  );
}
