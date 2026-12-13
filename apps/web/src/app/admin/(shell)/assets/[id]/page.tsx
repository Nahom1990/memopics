import { AdminNotice, AdminPageHeader } from "@/components/admin/admin-ui";
import { AssetDetail } from "@/components/admin/asset-detail";
import { adminApi } from "@/lib/admin-api";
import { requireStaffShell } from "@/lib/admin-session";
import type { AssetVersion, TemplateAsset } from "@/lib/admin-template-api";

interface AssetDetailResponse {
  asset: TemplateAsset;
  versions: AssetVersion[];
}

export default async function AdminAssetDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requireStaffShell();
  const { id } = await params;
  const result = await adminApi<AssetDetailResponse>(`/v1/admin/assets/${id}`);

  if (!result.ok || !result.data) {
    return (
      <div className="space-y-7">
        <AdminPageHeader
          eyebrow="Catalog"
          title="Asset unavailable"
          description="The asset could not be loaded for this session."
        />
        <AdminNotice tone="error">{result.detail ?? "Asset not found."}</AdminNotice>
      </div>
    );
  }

  return (
    <AssetDetail
      initialAsset={result.data.asset}
      initialVersions={result.data.versions}
      canDelete={session.role === "admin"}
    />
  );
}
