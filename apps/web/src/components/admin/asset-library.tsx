"use client";

import { Button, Card } from "@photobook/ui";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  fetchAdminAssets,
  importAdminAssetUrl,
  updateAdminAsset,
  type TemplateAsset,
} from "@/lib/admin-template-api";

import { AssetUploadDialog } from "./asset-upload-dialog";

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

function kindLabel(kind: TemplateAsset["kind"]): string {
  switch (kind) {
    case "sample_photo":
      return "Sample photo";
    case "cover_image":
      return "Cover image";
    case "background":
      return "Background";
    default:
      return kind.charAt(0).toUpperCase() + kind.slice(1);
  }
}

export function AssetLibrary({
  initialAssets,
  canDelete,
  urlImportEnabled,
}: {
  initialAssets: TemplateAsset[];
  canDelete: boolean;
  urlImportEnabled: boolean;
}) {
  const [assets, setAssets] = useState(initialAssets);
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("");
  const [tag, setTag] = useState("");
  const [licence, setLicence] = useState("");
  const [usageFilter, setUsageFilter] = useState<"" | "used" | "unused">("");
  const [includeArchived, setIncludeArchived] = useState(false);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadFiles, setUploadFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const [bulk, setBulk] = useState({
    licenceType: "",
    licence: "",
    tags: "",
    publicUse: "keep" as "keep" | "true" | "false",
  });
  const [urlForm, setUrlForm] = useState({
    url: "",
    name: "",
    kind: "sample_photo" as TemplateAsset["kind"],
    licenceType: "CC0 1.0",
    licence: "",
    tags: "",
    publicUse: true,
  });
  const [importingUrl, setImportingUrl] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await fetchAdminAssets({
        ...(q.trim() ? { q: q.trim() } : {}),
        ...(kind ? { kind } : {}),
        ...(tag.trim() ? { tag: tag.trim() } : {}),
        ...(licence.trim() ? { licence: licence.trim() } : {}),
        ...(usageFilter ? { usage: usageFilter } : {}),
        ...(includeArchived ? { includeArchived: true } : {}),
      });
      setAssets(result.items);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load the asset library.");
    } finally {
      setLoading(false);
    }
  }, [q, kind, tag, licence, usageFilter, includeArchived]);

  useEffect(() => {
    const timer = window.setTimeout(() => void refresh(), 220);
    return () => window.clearTimeout(timer);
  }, [refresh]);

  const selectedAssets = useMemo(
    () => assets.filter((asset) => selected.has(asset.id)),
    [assets, selected],
  );
  const allSelected = assets.length > 0 && assets.every((asset) => selected.has(asset.id));

  function pickFiles(files: File[]) {
    if (files.length === 0) return;
    setUploadFiles(files);
    setUploadOpen(true);
  }

  function onDrop(event: React.DragEvent<HTMLDivElement>) {
    event.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    const files = Array.from(event.dataTransfer.files ?? []);
    pickFiles(files);
  }

  function toggleSelected(id: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function applyBulk() {
    const licenceValue = bulk.licence.trim() || bulk.licenceType || undefined;
    const tags = bulk.tags
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean);
    setError(null);
    setNotice(null);
    try {
      for (const asset of selectedAssets) {
        await updateAdminAsset(asset.id, {
          ...(licenceValue ? { licence: licenceValue } : {}),
          ...(tags.length > 0 ? { tags } : {}),
          ...(bulk.publicUse === "keep" ? {} : { publicUse: bulk.publicUse === "true" }),
        });
      }
      setNotice(`Updated licence details for ${selectedAssets.length} asset(s).`);
      setSelected(new Set());
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update the selected assets.");
    }
  }

  async function importUrl() {
    if (!urlForm.url.trim() || !urlForm.name.trim()) {
      setError("A URL and name are required for URL import.");
      return;
    }
    setImportingUrl(true);
    setError(null);
    setNotice(null);
    try {
      await importAdminAssetUrl({
        url: urlForm.url.trim(),
        name: urlForm.name.trim(),
        kind: urlForm.kind,
        licence: urlForm.licence.trim() || urlForm.licenceType,
        tags: urlForm.tags
          .split(",")
          .map((entry) => entry.trim())
          .filter(Boolean),
        publicUse: urlForm.publicUse,
      });
      setNotice("URL copied into our storage and queued for processing.");
      setUrlForm((current) => ({ ...current, url: "", name: "" }));
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not import this URL.");
    } finally {
      setImportingUrl(false);
    }
  }

  return (
    <div
      className="space-y-5"
      data-testid="asset-dropzone"
      onDragEnter={(event) => {
        event.preventDefault();
        dragDepth.current += 1;
        setDragging(true);
      }}
      onDragOver={(event) => event.preventDefault()}
      onDragLeave={(event) => {
        event.preventDefault();
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setDragging(false);
      }}
      onDrop={onDrop}
    >
      <input
        ref={inputRef}
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/svg+xml,.svg"
        aria-label="Upload asset files"
        className="sr-only"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          pickFiles(files);
        }}
      />
      <div
        className={`rounded-xl border-2 border-dashed p-5 transition-colors ${
          dragging ? "border-brand-700 bg-brand-50" : "border-line bg-surface-raised"
        }`}
      >
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="font-serif text-lg font-semibold text-ink-950">
              Drop photos, stickers, logos or backgrounds here
            </p>
            <p className="mt-1 text-sm text-ink-600">
              JPEG, PNG, WebP, HEIC and SVG. Photos up to 50 MB, SVG up to 2 MB. SVG is sanitised on
              the server before it is stored or served.
            </p>
          </div>
          <Button type="button" onClick={() => inputRef.current?.click()}>
            Choose files
          </Button>
        </div>
        <p className="mt-3 text-xs text-ink-500" role="status" aria-live="polite">
          Uploads can be paused, retried and resumed after a refresh on this device.
        </p>
      </div>

      {notice ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-950">
          {notice}
        </div>
      ) : null}
      {error ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
          {error}
        </div>
      ) : null}

      <Card className="p-4">
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-5">
          <label className="text-sm font-medium text-ink-800 lg:col-span-2">
            Search
            <input
              type="search"
              value={q}
              onChange={(event) => setQ(event.target.value)}
              placeholder="Name, licence, attribution or source"
              className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
            />
          </label>
          <label className="text-sm font-medium text-ink-800">
            Kind
            <select
              value={kind}
              onChange={(event) => setKind(event.target.value)}
              className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
            >
              <option value="">All kinds</option>
              <option value="sample_photo">Sample photos</option>
              <option value="cover_image">Cover images</option>
              <option value="background">Backgrounds</option>
              <option value="sticker">Stickers</option>
              <option value="logo">Logos</option>
            </select>
          </label>
          <label className="text-sm font-medium text-ink-800">
            Tag
            <input
              value={tag}
              onChange={(event) => setTag(event.target.value)}
              placeholder="e.g. wedding"
              className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
            />
          </label>
          <label className="text-sm font-medium text-ink-800">
            Licence
            <input
              value={licence}
              onChange={(event) => setLicence(event.target.value)}
              placeholder="e.g. CC0"
              className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
            />
          </label>
          <label className="text-sm font-medium text-ink-800">
            Usage
            <select
              value={usageFilter}
              onChange={(event) => setUsageFilter(event.target.value as "" | "used" | "unused")}
              className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
            >
              <option value="">All assets</option>
              <option value="used">Used in templates</option>
              <option value="unused">Unused</option>
            </select>
          </label>
          <label className="flex items-center gap-2 self-end text-sm font-medium text-ink-800">
            <input
              type="checkbox"
              checked={includeArchived}
              onChange={(event) => setIncludeArchived(event.target.checked)}
              className="h-4 w-4"
            />
            Show archived
          </label>
          <div className="flex items-end gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => void refresh()}
              disabled={loading}
            >
              {loading ? "Loading…" : "Apply filters"}
            </Button>
            <Button type="button" variant="ghost" onClick={() => inputRef.current?.click()}>
              Upload
            </Button>
          </div>
        </div>
      </Card>

      {urlImportEnabled ? (
        <details className="rounded-xl border border-line bg-surface-raised p-4">
          <summary className="cursor-pointer text-sm font-semibold text-ink-950">
            Advanced: copy a public URL into our storage
          </summary>
          <p className="mt-2 text-xs text-ink-600">
            We fetch the file server-side with SSRF protection, size/type checks and timeout. It is
            copied into our storage; we never hotlink the source.
          </p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="text-sm font-medium text-ink-800 sm:col-span-2">
              Public file URL
              <input
                type="url"
                value={urlForm.url}
                onChange={(event) =>
                  setUrlForm((current) => ({ ...current, url: event.target.value }))
                }
                className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
              />
            </label>
            <label className="text-sm font-medium text-ink-800">
              Name
              <input
                value={urlForm.name}
                onChange={(event) =>
                  setUrlForm((current) => ({ ...current, name: event.target.value }))
                }
                className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
              />
            </label>
            <label className="text-sm font-medium text-ink-800">
              Kind
              <select
                value={urlForm.kind}
                onChange={(event) =>
                  setUrlForm((current) => ({
                    ...current,
                    kind: event.target.value as TemplateAsset["kind"],
                  }))
                }
                className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
              >
                <option value="sample_photo">Sample photo</option>
                <option value="cover_image">Cover image</option>
                <option value="background">Background</option>
                <option value="sticker">Sticker</option>
                <option value="logo">Logo</option>
              </select>
            </label>
            <label className="text-sm font-medium text-ink-800">
              Licence
              <select
                value={urlForm.licenceType}
                onChange={(event) =>
                  setUrlForm((current) => ({ ...current, licenceType: event.target.value }))
                }
                className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
              >
                {licenceOptions.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm font-medium text-ink-800">
              Licence details
              <input
                value={urlForm.licence}
                onChange={(event) =>
                  setUrlForm((current) => ({ ...current, licence: event.target.value }))
                }
                className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
              />
            </label>
            <label className="text-sm font-medium text-ink-800">
              Tags
              <input
                value={urlForm.tags}
                onChange={(event) =>
                  setUrlForm((current) => ({ ...current, tags: event.target.value }))
                }
                className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
              />
            </label>
            <div className="flex items-end">
              <Button
                type="button"
                variant="secondary"
                onClick={() => void importUrl()}
                disabled={importingUrl}
              >
                {importingUrl ? "Importing…" : "Copy URL into storage"}
              </Button>
            </div>
          </div>
        </details>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-600">
          {assets.length} asset{assets.length === 1 ? "" : "s"} shown
          {selected.size > 0 ? ` · ${selected.size} selected` : ""}
        </p>
        <div className="flex items-center gap-2">
          <label className="inline-flex items-center gap-2 text-xs font-medium text-ink-700">
            <input
              type="checkbox"
              checked={allSelected}
              onChange={(event) => {
                setSelected(
                  event.target.checked ? new Set(assets.map((asset) => asset.id)) : new Set(),
                );
              }}
              className="h-4 w-4"
            />
            Select all shown
          </label>
          {selected.size > 0 ? (
            <Button type="button" variant="ghost" onClick={() => setSelected(new Set())}>
              Clear
            </Button>
          ) : null}
        </div>
      </div>

      {assets.length === 0 ? (
        <Card className="p-8 text-center">
          <p className="font-serif text-lg font-semibold text-ink-950">No assets match.</p>
          <p className="mt-1 text-sm text-ink-600">Drop files above or clear the filters.</p>
        </Card>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {assets.map((asset) => (
            <li
              key={asset.id}
              className={`relative overflow-hidden rounded-xl border bg-surface-raised shadow-soft ${
                selected.has(asset.id) ? "border-brand-700 ring-2 ring-brand-200" : "border-line"
              }`}
            >
              <label className="absolute left-2 top-2 z-10 inline-flex h-7 w-7 items-center justify-center rounded-md bg-white/95 shadow-soft">
                <input
                  type="checkbox"
                  checked={selected.has(asset.id)}
                  onChange={() => toggleSelected(asset.id)}
                  className="h-4 w-4"
                  aria-label={`Select ${asset.name}`}
                />
              </label>
              <Link href={`/admin/assets/${asset.id}`} className="block">
                <span className="block aspect-square bg-surface-muted">
                  {asset.thumbUrl || asset.url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={asset.thumbUrl || asset.url}
                      alt={asset.name}
                      className="h-full w-full object-cover"
                      loading="lazy"
                    />
                  ) : (
                    <span className="flex h-full items-center justify-center px-2 text-center text-xs text-ink-500">
                      {asset.processingState === "failed" ? "Processing failed" : "Processing…"}
                    </span>
                  )}
                </span>
                <span className="block p-3">
                  <span className="block truncate text-sm font-semibold text-ink-950">
                    {asset.name}
                  </span>
                  <span className="mt-0.5 block truncate text-[11px] text-ink-600">
                    {kindLabel(asset.kind)} · {asset.licence}
                  </span>
                  <span className="mt-1 block text-[11px] text-ink-600">
                    Used in {asset.usage.count} template{asset.usage.count === 1 ? "" : "s"}
                  </span>
                  <span className="mt-1 flex flex-wrap gap-1">
                    {!asset.publicUse ? (
                      <span className="rounded-full bg-surface-muted px-1.5 py-0.5 text-[10px] font-medium text-ink-600">
                        internal only
                      </span>
                    ) : null}
                    {!asset.isActive ? (
                      <span className="bg-amber-100 text-amber-900 rounded-full px-1.5 py-0.5 text-[10px] font-medium">
                        archived
                      </span>
                    ) : null}
                    {asset.sanitised ? (
                      <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-medium text-emerald-900">
                        SVG cleaned
                      </span>
                    ) : null}
                    {asset.processingState === "failed" ? (
                      <span className="rounded-full bg-red-100 px-1.5 py-0.5 text-[10px] font-medium text-red-900">
                        failed
                      </span>
                    ) : null}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {selected.size > 0 ? (
        <div className="sticky bottom-3 z-20 rounded-xl border border-line bg-surface-raised p-4 shadow-lift">
          <p className="text-sm font-semibold text-ink-950">Bulk licence and tags</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <label className="text-sm font-medium text-ink-800">
              Licence
              <select
                value={bulk.licenceType}
                onChange={(event) =>
                  setBulk((current) => ({ ...current, licenceType: event.target.value }))
                }
                className="mt-1 min-h-10 w-full rounded-md border border-line bg-white px-2 text-sm"
              >
                <option value="">Keep existing</option>
                {licenceOptions.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm font-medium text-ink-800">
              Licence details
              <input
                value={bulk.licence}
                onChange={(event) =>
                  setBulk((current) => ({ ...current, licence: event.target.value }))
                }
                className="mt-1 min-h-10 w-full rounded-md border border-line bg-white px-2 text-sm"
              />
            </label>
            <label className="text-sm font-medium text-ink-800">
              Tags
              <input
                value={bulk.tags}
                onChange={(event) =>
                  setBulk((current) => ({ ...current, tags: event.target.value }))
                }
                placeholder="shared, wedding"
                className="mt-1 min-h-10 w-full rounded-md border border-line bg-white px-2 text-sm"
              />
            </label>
            <label className="text-sm font-medium text-ink-800">
              Public use
              <select
                value={bulk.publicUse}
                onChange={(event) =>
                  setBulk((current) => ({
                    ...current,
                    publicUse: event.target.value as "keep" | "true" | "false",
                  }))
                }
                className="mt-1 min-h-10 w-full rounded-md border border-line bg-white px-2 text-sm"
              >
                <option value="keep">Keep existing</option>
                <option value="true">Cleared</option>
                <option value="false">Internal only</option>
              </select>
            </label>
            <div className="flex items-end">
              <Button type="button" onClick={() => void applyBulk()}>
                Apply to {selected.size}
              </Button>
            </div>
          </div>
          {canDelete ? (
            <p className="mt-2 text-xs text-ink-600">
              Delete individual assets from their detail page. Deletion is blocked while published
              templates use the asset unless an admin explicitly overrides it.
            </p>
          ) : null}
        </div>
      ) : null}

      <AssetUploadDialog
        open={uploadOpen}
        files={uploadFiles}
        onOpenChange={setUploadOpen}
        onCompleted={(asset) => {
          setAssets((current) => [asset, ...current.filter((entry) => entry.id !== asset.id)]);
        }}
      />
    </div>
  );
}
