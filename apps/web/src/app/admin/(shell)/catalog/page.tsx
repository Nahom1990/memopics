import { Card } from "@photobook/ui";

import { AdminPageHeader } from "@/components/admin/admin-ui";
import { requireStaffShell } from "@/lib/admin-session";

export default async function AdminCatalogPage() {
  await requireStaffShell();
  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Catalog"
        title="Catalog groups and series"
        description="Create, rename and reorder groups in the next 5B slice."
      />
      <Card className="p-6">
        <p className="max-w-2xl text-sm leading-relaxed text-ink-700">
          Groups and gift-recipient sub-groups are already data-driven and feed the storefront
          filter bar. Their write APIs and reordering UI ship with template management so a filter
          change and its templates are reviewed together.
        </p>
      </Card>
    </div>
  );
}
