import { Card } from "@photobook/ui";

import { AdminPageHeader } from "@/components/admin/admin-ui";
import { requireStaffShell } from "@/lib/admin-session";

export default async function AdminTemplatesPage() {
  await requireStaffShell();
  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Catalog"
        title="Templates"
        description="Template authoring, versioning and publishing arrive in the next 5B slice."
      />
      <Card className="p-6">
        <h2 className="font-serif text-xl font-semibold text-ink-950">The catalog stays live</h2>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-700">
          The current 31 published templates continue to serve the storefront. Nothing in this slice
          changes their content. Template mode will let you mark photo and text slots, lock
          decoration, set repeatable spreads, run pre-flight and publish immutable versions.
        </p>
        <p className="mt-4 rounded-lg border border-line bg-surface-warm p-3 text-xs leading-relaxed text-ink-700 md:hidden">
          Template editing is a desktop workspace. On a phone, the builder will be read-only and
          will point you to a larger screen for changes.
        </p>
      </Card>
    </div>
  );
}
