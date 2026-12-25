import { AdminPageHeader } from "@/components/admin/admin-ui";
import { OrdersAdminClient } from "@/components/admin/orders/orders-admin-client";
import { requireStaffShell } from "@/lib/admin-session";

export default async function AdminOrdersPage() {
  const session = await requireStaffShell();
  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Orders"
        title="Orders & production"
        description="Search, filter and open orders. Staff actions are audited; designers see production fields only."
      />
      <OrdersAdminClient role={session.role as "admin" | "designer"} />
    </div>
  );
}
