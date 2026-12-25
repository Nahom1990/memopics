import { AdminPageHeader } from "@/components/admin/admin-ui";
import { OrderDetailClient } from "@/components/admin/orders/order-detail-client";
import { requireStaffShell } from "@/lib/admin-session";

export default async function AdminOrderDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requireStaffShell();
  const { id } = await params;
  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Orders"
        title="Order management"
        description="Status, payments, consent, notes and production controls."
      />
      <OrderDetailClient orderId={id} role={session.role as "admin" | "designer"} />
    </div>
  );
}
