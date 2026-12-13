import { AdminNotice, AdminPageHeader } from "@/components/admin/admin-ui";
import { AssetLibrary } from "@/components/admin/asset-library";
import { adminApi } from "@/lib/admin-api";
import { requireStaffShell } from "@/lib/admin-session";
import { serverEnv } from "@/env";
import type { TemplateAsset } from "@/lib/admin-template-api";

interface AssetsResponse {
  items: TemplateAsset[];
  total: number;
}

export default async function AdminAssetsPage() {
  const session = await requireStaffShell();
  const result = await adminApi<AssetsResponse>("/v1/admin/assets");

  return (
    <div className="space-y-7">
      <AdminPageHeader
        eyebrow="Catalog"
        title="Asset library"
        description="Upload and licence the photos, cover images, backgrounds, stickers and logos used in template books. Files are stored privately with immutable originals, checked by contents, and served through short-lived signed URLs. Publishing is blocked when a referenced asset is missing, unlicensed, archived or not cleared for public use."
      />

      {!result.ok || !result.data ? (
        <AdminNotice tone="error">{result.detail ?? "Could not load assets."}</AdminNotice>
      ) : (
        <AssetLibrary
          initialAssets={result.data.items}
          canDelete={session.role === "admin"}
          urlImportEnabled={serverEnv.ASSET_URL_IMPORT_ENABLED}
        />
      )}
    </div>
  );
}
