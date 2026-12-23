"use client";

import { Button, Card } from "@photobook/ui";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  deleteAdminAsset,
  fetchAdminAsset,
  updateAdminAsset,
  type AssetVersion,
  type TemplateAsset,
} from "@/lib/admin-template-api";

import { AssetUploadButton } from "./asset-upload-dialog";

const licenceOptions = [
  "CC0 1.0",
  "CC BY 4.0",
  "CC BY-SA 4.0",
  "Unsplash License",
  "Pexels License",
  "Own work",
  "Purchased licence",
  "Other",
] as const;

const kindOptions: Array<{ value: TemplateAsset["kind"]; label: string }> = [
  { value: "sample_photo", label: "Sample photo" },
  { value: "sticker", label: "Sticker" },
  { value: "logo", label: "Logo" },
  { value: "background", label: "Background or pattern" },
  { value: "cover_image", label: "Cover image" },
];

function splitTags(value: string): string[] {
  return value
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean)
    .slice(0, 20);
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("en-ET", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function formatBytes(value: number): string {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

function processingLabel(state: TemplateAsset["processingState"]): string {
  switch (state) {
    case "uploading":
      return "Uploading";
    case "processing":
      return "Processing derivatives";
    case "failed":
      return "Processing failed";
    default:
      return "Ready";
  }
}

export function AssetDetail({
  initialAsset,
  initialVersions,
  canDelete,
}: {
  initialAsset: TemplateAsset;
  initialVersions: AssetVersion[];
  canDelete: boolean;
}) {
  const [asset, setAsset] = useState(initialAsset);
  const [versions, setVersions] = useState(initialVersions);
  const [name, setName] = useState(initialAsset.name);
  const [kind, setKind] = useState<TemplateAsset["kind"]>(initialAsset.kind);
  const [licence, setLicence] = useState(initialAsset.licence);
  const [licenceUrl, setLicenceUrl] = useState(initialAsset.licenceUrl ?? "");
  const [attribution, setAttribution] = useState(initialAsset.attribution ?? "");
  const [source, setSource] = useState(initialAsset.source ?? "");
  const [tags, setTags] = useState(initialAsset.tags.join(", "));
  const [publicUse, setPublicUse] = useState(initialAsset.publicUse);
  const [isActive, setIsActive] = useState(initialAsset.isActive);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [override, setOverride] = useState(false);
  const pollTimer = useRef<number | null>(null);

  const refresh = useCallback(async () => {
    const result = await fetchAdminAsset(asset.id);
    setAsset(result.asset);
    setVersions(result.versions);
    return result.asset;
  }, [asset.id]);

  useEffect(() => {
    if (asset.processingState !== "processing" && asset.processingState !== "uploading") {
      if (pollTimer.current) window.clearTimeout(pollTimer.current);
      pollTimer.current = null;
      return;
    }
    pollTimer.current = window.setTimeout(() => {
      void refresh().catch(() => undefined);
    }, 2000);
    return () => {
      if (pollTimer.current) window.clearTimeout(pollTimer.current);
      pollTimer.current = null;
    };
  }, [asset.processingState, refresh]);

  const usageLinks = useMemo(
    () => [...asset.usage.published, ...asset.usage.templates],
    [asset.usage],
  );

  async function save() {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await updateAdminAsset(asset.id, {
        name: name.trim(),
        kind,
        licence: licence.trim(),
        licenceUrl: licenceUrl.trim() || null,
        attribution: attribution.trim() || null,
        source: source.trim() || null,
        tags: splitTags(tags),
        publicUse,
        isActive,
      });
      setAsset(updated);
      setNotice("Asset metadata saved and audited.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the asset.");
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    setDeleting(true);
    setDeleteError(null);
    try {
      const result = await deleteAdminAsset(asset.id, override);
      window.location.href = result.archived
        ? "/admin/assets?message=Asset%20is%20used%20by%20a%20published%20template%2C%20so%20it%20was%20archived."
        : "/admin/assets?message=Asset%20deleted.";
    } catch (cause) {
      setDeleteError(cause instanceof Error ? cause.message : "Could not delete the asset.");
      setConfirmingDelete(true);
    } finally {
      setDeleting(false);
    }
  }

  const preview = asset.previewUrl || asset.cardUrl || asset.thumbUrl;

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-brand-700">
            Asset · {asset.kind.replace("_", " ")}
          </p>
          <h1 className="mt-1 font-serif text-3xl font-semibold text-ink-950">{asset.name}</h1>
          <p className="mt-2 max-w-3xl text-sm text-ink-600">
            Uploads are checked by contents, processed into derivatives and stored privately with
            immutable originals. Signed preview URLs expire; templates reference the asset id, not a
            public URL.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <AssetUploadButton
            replacementAssetId={asset.id}
            fixedKind={asset.kind}
            label="Replace file"
            title={`Replace ${asset.name}`}
            onCompleted={() => {
              setNotice("Replacement uploaded. Processing will update the preview when ready.");
              void refresh().catch(() => undefined);
            }}
          />
          <Link
            href="/admin/assets"
            className="inline-flex min-h-11 items-center rounded-md border border-line px-4 text-sm font-medium text-ink-900 hover:bg-surface-muted"
          >
            Back to assets
          </Link>
        </div>
      </div>

      {notice ? (
        <div
          role="status"
          className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900"
        >
          {notice}
        </div>
      ) : null}
      {error ? (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900"
        >
          {error}
        </div>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <Card className="p-5">
          <form
            className="grid gap-4 sm:grid-cols-2"
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            <label className="text-sm font-medium text-ink-800 sm:col-span-2">
              Name
              <input
                required
                maxLength={160}
                value={name}
                onChange={(event) => setName(event.target.value)}
                className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
              />
            </label>
            <label className="text-sm font-medium text-ink-800">
              Kind
              <select
                value={kind}
                onChange={(event) => setKind(event.target.value as TemplateAsset["kind"])}
                className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
              >
                {kindOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm font-medium text-ink-800">
              Licence
              <input
                required
                list="asset-licence-options"
                maxLength={160}
                value={licence}
                onChange={(event) => setLicence(event.target.value)}
                className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
              />
              <datalist id="asset-licence-options">
                {licenceOptions.map((option) => (
                  <option key={option} value={option} />
                ))}
              </datalist>
            </label>
            <label className="text-sm font-medium text-ink-800">
              Licence URL
              <input
                type="url"
                value={licenceUrl}
                onChange={(event) => setLicenceUrl(event.target.value)}
                className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
              />
            </label>
            <label className="text-sm font-medium text-ink-800">
              Source
              <input
                maxLength={300}
                value={source}
                onChange={(event) => setSource(event.target.value)}
                placeholder="Photographer, agency or URL"
                className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
              />
            </label>
            <label className="text-sm font-medium text-ink-800 sm:col-span-2">
              Attribution
              <input
                maxLength={300}
                value={attribution}
                onChange={(event) => setAttribution(event.target.value)}
                className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
              />
            </label>
            <label className="text-sm font-medium text-ink-800 sm:col-span-2">
              Tags (comma separated)
              <input
                value={tags}
                onChange={(event) => setTags(event.target.value)}
                className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
              />
            </label>
            <label className="flex items-start gap-2 text-sm font-medium text-ink-800">
              <input
                type="checkbox"
                checked={publicUse}
                onChange={(event) => setPublicUse(event.target.checked)}
                className="mt-1 h-4 w-4"
              />
              Cleared for public and customer books
            </label>
            <label className="flex items-start gap-2 text-sm font-medium text-ink-800">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(event) => setIsActive(event.target.checked)}
                className="mt-1 h-4 w-4"
              />
              Active in pickers and publishing
            </label>
            <div className="sm:col-span-2">
              <Button type="submit" disabled={saving}>
                {saving ? "Saving…" : "Save asset"}
              </Button>
            </div>
          </form>
        </Card>

        <aside className="space-y-5">
          <Card className="p-5">
            <div className="relative aspect-square overflow-hidden rounded-lg border border-line bg-surface-muted">
              {preview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={preview} alt={asset.name} className="h-full w-full object-contain p-3" />
              ) : (
                <span className="flex h-full items-center justify-center text-sm text-ink-500">
                  No preview yet
                </span>
              )}
            </div>
            <dl className="mt-4 space-y-2 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-ink-500">State</dt>
                <dd className="font-medium text-ink-900">
                  {processingLabel(asset.processingState)}
                  {asset.failureReason ? (
                    <span className="mt-1 block text-xs text-red-700">{asset.failureReason}</span>
                  ) : null}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-500">Version</dt>
                <dd className="font-medium text-ink-900">v{asset.currentVersion}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-500">Dimensions</dt>
                <dd className="font-medium text-ink-900">
                  {asset.widthPx && asset.heightPx ? `${asset.widthPx} × ${asset.heightPx}px` : "—"}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-500">File</dt>
                <dd className="text-right font-medium text-ink-900">
                  {asset.mimeType}
                  <span className="block text-xs text-ink-500">{formatBytes(asset.sizeBytes)}</span>
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-500">Checksum</dt>
                <dd className="max-w-[12rem] truncate font-mono text-xs text-ink-700">
                  {asset.checksumSha256 ?? "—"}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-500">Used in</dt>
                <dd className="text-right font-medium text-ink-900">
                  {asset.usage.count} template{asset.usage.count === 1 ? "" : "s"}
                </dd>
              </div>
            </dl>
            {usageLinks.length > 0 ? (
              <ul className="mt-3 space-y-1 border-t border-line pt-3 text-sm">
                {usageLinks.map((entry) => (
                  <li key={`${entry.id}-${entry.status}`}>
                    <Link
                      href={`/admin/templates/${entry.id}`}
                      className="text-brand-700 underline-offset-2 hover:underline"
                    >
                      {entry.name}
                    </Link>{" "}
                    <span className="text-xs text-ink-500">({entry.status})</span>
                  </li>
                ))}
              </ul>
            ) : null}
            {asset.warnings.length > 0 ? (
              <div className="mt-4 border-t border-line pt-3">
                <h2 className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-600">
                  Upload warnings
                </h2>
                <ul className="text-amber-900 mt-2 space-y-1 text-xs">
                  {asset.warnings.map((warning) => (
                    <li key={warning.code}>{warning.message}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            {asset.sanitisedRemoved.length > 0 ? (
              <div className="mt-4 border-t border-line pt-3">
                <h2 className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-600">
                  Removed from SVG
                </h2>
                <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-ink-700">
                  {asset.sanitisedRemoved.map((entry, index) => (
                    <li key={`${entry}-${index}`}>{entry}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </Card>

          {canDelete ? (
            <Card className="p-5">
              <h2 className="font-serif text-lg font-semibold text-ink-950">Delete asset</h2>
              <p className="mt-1 text-xs text-ink-600">
                Assets used by a published template cannot be deleted without an explicit admin
                override. Overriding archives the asset so published books keep working.
              </p>
              {deleteError ? (
                <p role="alert" className="mt-2 text-xs text-red-800">
                  {deleteError}
                </p>
              ) : null}
              {confirmingDelete ? (
                <div className="mt-3 space-y-3">
                  <label className="flex items-start gap-2 text-xs font-medium text-ink-800">
                    <input
                      type="checkbox"
                      checked={override}
                      onChange={(event) => setOverride(event.target.checked)}
                      className="mt-0.5 h-4 w-4"
                    />
                    Override the published-template guard and archive instead
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="danger" disabled={deleting} onClick={() => void remove()}>
                      {deleting ? "Deleting…" : "Confirm delete"}
                    </Button>
                    <Button variant="ghost" onClick={() => setConfirmingDelete(false)}>
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : (
                <Button variant="danger" className="mt-3" onClick={() => setConfirmingDelete(true)}>
                  Delete asset
                </Button>
              )}
            </Card>
          ) : null}
        </aside>
      </div>

      <Card className="p-5">
        <h2 className="font-serif text-xl font-semibold text-ink-950">Version history</h2>
        <p className="mt-1 text-sm text-ink-600">
          Replacing a file keeps this asset id and appends an immutable version. The old preview
          stays available if processing fails.
        </p>
        <div className="mt-4 overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <caption className="sr-only">Asset versions</caption>
            <thead className="border-b border-line text-xs uppercase tracking-[0.08em] text-ink-600">
              <tr>
                <th scope="col" className="px-3 py-2">
                  Version
                </th>
                <th scope="col" className="px-3 py-2">
                  File
                </th>
                <th scope="col" className="px-3 py-2">
                  Dimensions
                </th>
                <th scope="col" className="px-3 py-2">
                  Checksum
                </th>
                <th scope="col" className="px-3 py-2">
                  Added
                </th>
              </tr>
            </thead>
            <tbody>
              {versions.map((version) => (
                <tr key={version.id} className="border-b border-line last:border-0">
                  <td className="px-3 py-3 font-mono text-xs">
                    v{version.version}
                    {version.version === asset.currentVersion ? (
                      <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-emerald-900">
                        current
                      </span>
                    ) : null}
                  </td>
                  <td className="px-3 py-3 text-ink-700">
                    {version.originalFilename}
                    <span className="block text-[11px] text-ink-500">
                      {version.mimeType} · {formatBytes(version.sizeBytes)}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-ink-700">
                    {version.widthPx && version.heightPx
                      ? `${version.widthPx} × ${version.heightPx}px`
                      : "—"}
                  </td>
                  <td className="max-w-[12rem] truncate px-3 py-3 font-mono text-xs text-ink-600">
                    {version.checksumSha256 ?? "—"}
                  </td>
                  <td className="px-3 py-3 text-ink-600">{formatDate(version.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
