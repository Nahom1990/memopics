import { Card } from "@photobook/ui";

import { AdminPageHeader } from "@/components/admin/admin-ui";
import { requireStaffShell } from "@/lib/admin-session";

export default async function AdminAssetsPage() {
  await requireStaffShell();
  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Library"
        title="Assets"
        description="Stickers, backgrounds, logos and sample photos with licence tracking arrive next."
      />
      <Card className="p-6">
        <p className="max-w-2xl text-sm leading-relaxed text-ink-700">
          SVG sanitisation, licence enforcement and usage tracking are part of the template
          management slice. No asset uploads are accepted from this page today.
        </p>
      </Card>
    </div>
  );
}
