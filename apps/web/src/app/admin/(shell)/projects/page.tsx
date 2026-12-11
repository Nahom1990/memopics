import { Card } from "@photobook/ui";

import { AdminPageHeader } from "@/components/admin/admin-ui";
import { requireStaffShell } from "@/lib/admin-session";

export default async function AdminProjectsPage() {
  await requireStaffShell();
  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Customers"
        title="Projects"
        description="Designer project access and the audit-labelled designer edit mode arrive next."
      />
      <Card className="p-6">
        <p className="max-w-2xl text-sm leading-relaxed text-ink-700">
          Dashboard recent projects already show owner email and template. Opening a customer’s
          project requires the designer-access permission, revision lock notice and snapshot tools
          planned for the next slice.
        </p>
      </Card>
    </div>
  );
}
