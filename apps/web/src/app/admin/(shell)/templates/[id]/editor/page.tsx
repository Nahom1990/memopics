import { Card } from "@photobook/ui";
import Link from "next/link";

import { AdminPageHeader } from "@/components/admin/admin-ui";
import { TemplateEditorRoot } from "@/components/admin/template-editor-root";
import { adminApi } from "@/lib/admin-api";
import { requireStaffShell } from "@/lib/admin-session";
import type { AdminTemplateDetail, TemplateAsset } from "@/lib/admin-template-api";

interface AssetsResponse {
  items: TemplateAsset[];
}

export default async function AdminTemplateEditorPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requireStaffShell();
  const { id } = await params;
  const [result, assets] = await Promise.all([
    adminApi<AdminTemplateDetail>(`/v1/admin/templates/${id}`),
    adminApi<AssetsResponse>("/v1/admin/assets?limit=500"),
  ]);

  if (!result.ok || !result.data) {
    return (
      <div className="space-y-6">
        <AdminPageHeader
          eyebrow="Template mode"
          title="Template unavailable"
          description="The template could not be loaded for this session."
        />
        <Card className="p-6">
          <p role="alert" className="text-sm text-red-900">
            {result.detail ?? "Template not found."}
          </p>
          <Link
            href="/admin/templates"
            className="mt-4 inline-flex min-h-11 items-center rounded-md border border-line px-4 text-sm font-medium text-ink-900"
          >
            Back to templates
          </Link>
        </Card>
      </div>
    );
  }

  return (
    <TemplateEditorRoot
      template={result.data}
      role={session.role}
      assets={assets.data?.items ?? []}
    />
  );
}
