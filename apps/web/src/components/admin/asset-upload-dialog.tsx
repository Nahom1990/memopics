"use client";

import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@photobook/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  abortAssetUpload,
  completeAssetUpload,
  fetchAdminAsset,
  fetchIncompleteAssetUploads,
  initAssetReplace,
  initAssetUpload,
  signAssetUploadParts,
  type TemplateAsset,
} from "@/lib/admin-template-api";

import {
  listAssetUploads,
  removeAssetUpload,
  saveAssetUpload,
  type StoredAssetUpload,
} from "./asset-upload-store";

type TaskStatus =
  "queued" | "uploading" | "processing" | "ready" | "failed" | "cancelled" | "paused";

interface UploadTask {
  localId: string;
  file: File;
  name: string;
  kind: TemplateAsset["kind"];
  licence: string;
  licenceType: string;
  licenceUrl: string;
  attribution: string;
  source: string;
  tags: string[];
  publicUse: boolean;
  status: TaskStatus;
  progress: number;
  uploadId?: string;
  assetId?: string;
  partSizeBytes?: number;
  totalParts?: number;
  uploadedParts: number[];
  error: string | null;
  warnings?: TemplateAsset["warnings"];
  sanitisedRemoved?: string[];
  asset?: TemplateAsset;
}

class UploadCancelled extends Error {}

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

const acceptedTypes = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
  "image/svg+xml",
]);

function mimeForFile(file: File): string {
  const type = file.type.toLowerCase().replace("image/jpg", "image/jpeg");
  if (acceptedTypes.has(type)) return type;
  const extension = file.name.toLowerCase().split(".").pop();
  switch (extension) {
    case "png":
      return "image/png";
    case "webp":
      return "image/webp";
    case "heic":
      return "image/heic";
    case "heif":
      return "image/heif";
    case "svg":
      return "image/svg+xml";
    default:
      return "image/jpeg";
  }
}

function nameFromFile(filename: string): string {
  return filename
    .replace(/\.[^.]+$/, "")
    .replace(/[_-]+/g, " ")
    .trim()
    .slice(0, 160);
}

function newLocalId(): string {
  return crypto.randomUUID();
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function putPart(
  url: string,
  body: Blob,
  mimeType: string,
  onProgress: (loaded: number) => void,
  register: (xhr: XMLHttpRequest) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    register(xhr);
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", mimeType);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new Error(`Storage rejected the part (${xhr.status}).`));
    };
    xhr.onerror = () => reject(new Error("The connection dropped while uploading."));
    xhr.onabort = () => reject(new UploadCancelled());
    xhr.send(body);
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function AssetUploadDialog({
  open,
  files,
  onOpenChange,
  onCompleted,
  defaultKind = "sample_photo",
  replacementAssetId,
  fixedKind,
  title = "Upload assets",
}: {
  open: boolean;
  files: File[];
  onOpenChange: (open: boolean) => void;
  onCompleted?: (asset: TemplateAsset) => void;
  defaultKind?: TemplateAsset["kind"];
  replacementAssetId?: string;
  fixedKind?: TemplateAsset["kind"];
  title?: string;
}) {
  const [tasks, setTasks] = useState<UploadTask[]>([]);
  const tasksRef = useRef<UploadTask[]>([]);
  const blobsRef = useRef(new Map<string, File>());
  const xhrRef = useRef(new Map<string, XMLHttpRequest>());
  const cancelledRef = useRef(new Set<string>());
  const runningRef = useRef(new Set<string>());
  const pausedRef = useRef(false);
  const waitersRef = useRef<Array<() => void>>([]);
  const [paused, setPaused] = useState(false);
  const [starting, setStarting] = useState(false);
  const [incomplete, setIncomplete] = useState<StoredAssetUpload[]>([]);
  const [bulk, setBulk] = useState({
    kind: fixedKind ?? defaultKind,
    licenceType: "CC0 1.0",
    licence: "",
    licenceUrl: "",
    attribution: "",
    source: "",
    tags: "",
    publicUse: true,
  });

  const updateTasks = useCallback((update: (current: UploadTask[]) => UploadTask[]) => {
    const next = update(tasksRef.current);
    tasksRef.current = next;
    setTasks(next);
  }, []);

  const updateTask = useCallback(
    (localId: string, patch: Partial<UploadTask>) => {
      updateTasks((current) =>
        current.map((task) => (task.localId === localId ? { ...task, ...patch } : task)),
      );
    },
    [updateTasks],
  );

  const releaseWaiters = useCallback(() => {
    const waiters = waitersRef.current.splice(0);
    for (const waiter of waiters) waiter();
  }, []);

  const gate = useCallback(async (localId: string) => {
    while (pausedRef.current && !cancelledRef.current.has(localId)) {
      await new Promise<void>((resolve) => waitersRef.current.push(resolve));
    }
    if (cancelledRef.current.has(localId)) throw new UploadCancelled();
  }, []);

  function currentMetadata() {
    return {
      kind: fixedKind ?? bulk.kind,
      licence: bulk.licence.trim() || bulk.licenceType,
      licenceType: bulk.licenceType,
      licenceUrl: bulk.licenceUrl.trim() || null,
      attribution: bulk.attribution.trim() || null,
      source: bulk.source.trim() || bulk.licenceType,
      tags: bulk.tags
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean)
        .slice(0, 20),
      publicUse: bulk.publicUse,
    };
  }

  useEffect(() => {
    if (!open) return;
    if (!replacementAssetId) {
      void listAssetUploads()
        .then(async (records) => {
          const server = await fetchIncompleteAssetUploads().catch(() => ({ items: [] }));
          const ids = new Set(server.items.map((item) => item.uploadId));
          setIncomplete(records.filter((record) => !record.uploadId || ids.has(record.uploadId)));
        })
        .catch(() => setIncomplete([]));
    }
    if (files.length === 0) return;
    const metadata = currentMetadata();
    const next: UploadTask[] = files.map((file) => ({
      localId: newLocalId(),
      file,
      name:
        files.length === 1
          ? nameFromFile(file.name) || file.name
          : nameFromFile(file.name) || file.name,
      kind: metadata.kind,
      licence: metadata.licence,
      licenceType: metadata.licenceType,
      licenceUrl: metadata.licenceUrl ?? "",
      attribution: metadata.attribution ?? "",
      source: metadata.source ?? "",
      tags: metadata.tags,
      publicUse: metadata.publicUse,
      status: "queued",
      progress: 0,
      uploadedParts: [],
      error: null,
    }));
    blobsRef.current = new Map(next.map((task) => [task.localId, task.file]));
    cancelledRef.current.clear();
    updateTasks(() => next);
    // The form and file list intentionally initialise once per open action.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, files, replacementAssetId]);

  async function ensureRecord(task: UploadTask): Promise<StoredAssetUpload> {
    const existing = await listAssetUploads();
    const found = existing.find((record) => record.localId === task.localId);
    if (found) return found;
    const record: StoredAssetUpload = {
      localId: task.localId,
      ...(task.assetId ? { assetId: task.assetId } : {}),
      ...(task.uploadId ? { uploadId: task.uploadId } : {}),
      filename: task.file.name,
      mimeType: mimeForFile(task.file),
      sizeBytes: task.file.size,
      kind: task.kind,
      name: task.name,
      licence: task.licence,
      licenceType: task.licenceType,
      licenceUrl: task.licenceUrl || null,
      attribution: task.attribution || null,
      source: task.source || null,
      tags: task.tags,
      publicUse: task.publicUse,
      ...(task.partSizeBytes ? { partSizeBytes: task.partSizeBytes } : {}),
      ...(task.totalParts ? { totalParts: task.totalParts } : {}),
      uploadedParts: task.uploadedParts,
      blob: task.file,
      createdAt: new Date().toISOString(),
    };
    await saveAssetUpload(record).catch(() => undefined);
    return record;
  }

  async function retry<T>(localId: string, operation: () => Promise<T>): Promise<T> {
    let attempt = 0;
    for (;;) {
      await gate(localId);
      try {
        return await operation();
      } catch (error) {
        if (error instanceof UploadCancelled) throw error;
        attempt += 1;
        if (attempt >= 3) throw error;
        updateTask(localId, { error: error instanceof Error ? error.message : "Upload failed." });
        await delay(500 * 2 ** attempt);
      }
    }
  }

  async function pollAsset(assetId: string): Promise<TemplateAsset> {
    for (let attempt = 0; attempt < 90; attempt += 1) {
      await delay(1200);
      const result = await fetchAdminAsset(assetId);
      if (result.asset.processingState === "ready") return result.asset;
      if (result.asset.processingState === "failed") {
        throw new Error(result.asset.failureReason ?? "This asset could not be processed.");
      }
    }
    throw new Error("Processing is taking longer than expected. Refresh to check again.");
  }

  async function uploadTask(localId: string) {
    const task = tasksRef.current.find((entry) => entry.localId === localId);
    if (!task || task.status === "ready") return;
    const file = blobsRef.current.get(localId) ?? task.file;
    if (!file) {
      updateTask(localId, { status: "failed", error: "Re-add this file to resume." });
      return;
    }
    updateTask(localId, { status: "uploading", error: null });
    try {
      await ensureRecord(task);
      let uploadId = task.uploadId;
      let assetId = task.assetId;
      let partSizeBytes = task.partSizeBytes;
      let totalParts = task.totalParts;
      if (!uploadId || !assetId) {
        const init = replacementAssetId
          ? await retry(localId, () =>
              initAssetReplace(replacementAssetId, {
                filename: file.name,
                mimeType: mimeForFile(file),
                sizeBytes: file.size,
              }),
            )
          : await retry(localId, () =>
              initAssetUpload({
                filename: file.name,
                mimeType: mimeForFile(file),
                sizeBytes: file.size,
                name: task.name,
                kind: task.kind,
                licence: task.licence,
                licenceType: task.licenceType,
                licenceUrl: task.licenceUrl || null,
                attribution: task.attribution || null,
                source: task.source || null,
                tags: task.tags,
                publicUse: task.publicUse,
              }),
            );
        uploadId = init.uploadId;
        assetId = init.assetId;
        partSizeBytes = init.partSizeBytes;
        totalParts = init.totalParts;
        updateTask(localId, { uploadId, assetId, partSizeBytes, totalParts });
        await saveAssetUpload({
          ...(await ensureRecord(task)),
          uploadId,
          assetId,
          partSizeBytes,
          totalParts,
        }).catch(() => undefined);
      }
      if (!uploadId || !assetId || !partSizeBytes || !totalParts) {
        throw new Error("The upload session is incomplete.");
      }
      const signed = await retry(localId, () =>
        signAssetUploadParts(
          uploadId as string,
          Array.from({ length: totalParts as number }, (_, index) => index + 1),
        ),
      );
      const urls = new Map(signed.parts.map((part) => [part.partNumber, part.url]));
      const uploaded = new Set(signed.uploadedParts);
      updateTask(localId, {
        uploadedParts: [...uploaded],
        progress: Math.min(0.95, (uploaded.size * partSizeBytes) / file.size),
      });
      for (let partNumber = 1; partNumber <= totalParts; partNumber += 1) {
        if (uploaded.has(partNumber)) continue;
        await gate(localId);
        const offset = (partNumber - 1) * partSizeBytes;
        const blob = file.slice(offset, Math.min(offset + partSizeBytes, file.size));
        let url = urls.get(partNumber);
        if (!url) {
          const refreshed = await signAssetUploadParts(uploadId, [partNumber]);
          url = refreshed.parts.find((part) => part.partNumber === partNumber)?.url;
        }
        if (!url) throw new Error("Could not sign this upload part.");
        const sentBefore = uploaded.size * partSizeBytes;
        await putPart(
          url,
          blob,
          mimeForFile(file),
          (loaded) => {
            const estimate = Math.min(
              file.size,
              sentBefore + (partNumber - 1) * partSizeBytes + loaded,
            );
            updateTask(localId, { progress: Math.min(0.97, estimate / file.size) });
          },
          (xhr) => xhrRef.current.set(localId, xhr),
        );
        xhrRef.current.delete(localId);
        uploaded.add(partNumber);
        updateTask(localId, { uploadedParts: [...uploaded] });
        await saveAssetUpload({
          ...(await ensureRecord(task)),
          uploadId,
          assetId,
          uploadedParts: [...uploaded],
        }).catch(() => undefined);
      }
      updateTask(localId, { status: "processing", progress: 0.98 });
      await retry(localId, () => completeAssetUpload(uploadId as string, []));
      const asset = await pollAsset(assetId);
      updateTask(localId, {
        status: "ready",
        progress: 1,
        asset,
        warnings: asset.warnings,
        sanitisedRemoved: asset.sanitisedRemoved,
      });
      await removeAssetUpload(localId).catch(() => undefined);
      onCompleted?.(asset);
    } catch (error) {
      xhrRef.current.delete(localId);
      if (error instanceof UploadCancelled) {
        updateTask(localId, { status: "cancelled", error: "Cancelled." });
        return;
      }
      updateTask(localId, {
        status: "failed",
        error: error instanceof Error ? error.message : "Upload failed.",
      });
    }
  }

  async function pump() {
    if (pausedRef.current) return;
    const slots = Math.max(0, 2 - runningRef.current.size);
    if (slots === 0) return;
    const candidates = tasksRef.current
      .filter((task) => task.status === "queued" && !runningRef.current.has(task.localId))
      .slice(0, slots);
    for (const task of candidates) {
      runningRef.current.add(task.localId);
      void uploadTask(task.localId).finally(() => {
        runningRef.current.delete(task.localId);
        void pump();
      });
    }
  }

  function start() {
    if (starting) return;
    setStarting(true);
    const metadata = currentMetadata();
    const grouped = new Map<string, string>();
    for (const task of tasksRef.current) {
      if (task.status !== "queued" && task.status !== "failed") continue;
      const groupKey = `${task.name}|${task.file.size}|${task.file.lastModified}`;
      if (grouped.has(groupKey) && task.status === "queued") continue;
      grouped.set(groupKey, task.localId);
    }
    updateTasks((current) =>
      current.map((task) => {
        if (task.status !== "queued") return task;
        return {
          ...task,
          ...metadata,
          licenceUrl: metadata.licenceUrl ?? "",
          attribution: metadata.attribution ?? "",
          source: metadata.source ?? "",
          status: "queued",
        };
      }),
    );
    for (const task of tasksRef.current) {
      blobsRef.current.set(task.localId, task.file);
    }
    setStarting(false);
    void pump();
  }

  function togglePause() {
    pausedRef.current = !pausedRef.current;
    setPaused(pausedRef.current);
    if (!pausedRef.current) {
      releaseWaiters();
      void pump();
    }
  }

  async function cancel(localId: string) {
    const task = tasksRef.current.find((entry) => entry.localId === localId);
    if (!task) return;
    cancelledRef.current.add(localId);
    xhrRef.current.get(localId)?.abort();
    if (task.uploadId) await abortAssetUpload(task.uploadId).catch(() => undefined);
    updateTask(localId, { status: "cancelled", error: "Cancelled." });
    await removeAssetUpload(localId).catch(() => undefined);
    releaseWaiters();
  }

  function retryTask(localId: string) {
    cancelledRef.current.delete(localId);
    updateTask(localId, { status: "queued", error: null });
    void pump();
  }

  async function resumeStored(record: StoredAssetUpload) {
    const file = new File([record.blob], record.filename, { type: record.mimeType });
    const task: UploadTask = {
      localId: record.localId,
      file,
      name: record.name,
      kind: record.kind as TemplateAsset["kind"],
      licence: record.licence,
      licenceType: record.licenceType ?? "Other",
      licenceUrl: record.licenceUrl ?? "",
      attribution: record.attribution ?? "",
      source: record.source ?? "",
      tags: record.tags,
      publicUse: record.publicUse,
      status: "queued",
      progress: 0,
      ...(record.uploadId ? { uploadId: record.uploadId } : {}),
      ...(record.assetId ? { assetId: record.assetId } : {}),
      ...(record.partSizeBytes ? { partSizeBytes: record.partSizeBytes } : {}),
      ...(record.totalParts ? { totalParts: record.totalParts } : {}),
      uploadedParts: record.uploadedParts,
      error: null,
    };
    blobsRef.current.set(task.localId, file);
    updateTasks((current) => [...current, task]);
    setIncomplete((current) => current.filter((entry) => entry.localId !== record.localId));
    void pump();
  }

  function handleOpenChange(next: boolean) {
    if (!next) {
      setTasks([]);
      tasksRef.current = [];
      blobsRef.current.clear();
      cancelledRef.current.clear();
      pausedRef.current = false;
      setPaused(false);
      setIncomplete([]);
    }
    onOpenChange(next);
  }

  const readyCount = tasks.filter((task) => task.status === "ready").length;
  const canStart = tasks.some((task) => task.status === "queued" || task.status === "failed");
  const metadata = useMemo(
    () => ({
      kind: fixedKind ?? bulk.kind,
      licence: bulk.licence.trim() || bulk.licenceType,
      licenceType: bulk.licenceType,
      licenceUrl: bulk.licenceUrl.trim() || null,
      attribution: bulk.attribution.trim() || null,
      source: bulk.source.trim() || bulk.licenceType,
      tags: bulk.tags
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean)
        .slice(0, 20),
      publicUse: bulk.publicUse,
    }),
    [bulk, fixedKind],
  );

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-h-[92vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {replacementAssetId
              ? "The asset id stays the same. The previous file is kept as an audited version."
              : "Files are checked by their contents on the server. SVG is sanitised automatically and the removed items are listed after processing."}
          </DialogDescription>
        </DialogHeader>

        {!replacementAssetId ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm font-medium text-ink-800">
              Shared licence
              <select
                value={bulk.licenceType}
                onChange={(event) =>
                  setBulk((current) => ({ ...current, licenceType: event.target.value }))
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
              Licence details / free text
              <input
                value={bulk.licence}
                onChange={(event) =>
                  setBulk((current) => ({ ...current, licence: event.target.value }))
                }
                placeholder="Optional: creator, permit number or terms"
                className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
              />
            </label>
            {!fixedKind ? (
              <label className="text-sm font-medium text-ink-800">
                Kind for these files
                <select
                  value={bulk.kind}
                  onChange={(event) =>
                    setBulk((current) => ({
                      ...current,
                      kind: event.target.value as TemplateAsset["kind"],
                    }))
                  }
                  className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
                >
                  <option value="sample_photo">Sample photo</option>
                  <option value="sticker">Sticker</option>
                  <option value="logo">Logo</option>
                  <option value="background">Background / pattern</option>
                  <option value="cover_image">Cover image</option>
                </select>
              </label>
            ) : null}
            <label className="text-sm font-medium text-ink-800">
              Source / credit URL
              <input
                value={bulk.source}
                onChange={(event) =>
                  setBulk((current) => ({ ...current, source: event.target.value }))
                }
                placeholder="https://… or studio archive"
                className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
              />
            </label>
            <label className="text-sm font-medium text-ink-800">
              Licence URL
              <input
                type="url"
                value={bulk.licenceUrl}
                onChange={(event) =>
                  setBulk((current) => ({ ...current, licenceUrl: event.target.value }))
                }
                placeholder="https://creativecommons.org/…"
                className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
              />
            </label>
            <label className="text-sm font-medium text-ink-800">
              Attribution
              <input
                value={bulk.attribution}
                onChange={(event) =>
                  setBulk((current) => ({ ...current, attribution: event.target.value }))
                }
                placeholder="Photo: Name / Studio"
                className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
              />
            </label>
            <label className="text-sm font-medium text-ink-800">
              Tags (comma separated)
              <input
                value={bulk.tags}
                onChange={(event) =>
                  setBulk((current) => ({ ...current, tags: event.target.value }))
                }
                className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
              />
            </label>
            <label className="flex items-start gap-2 text-sm font-medium text-ink-800 sm:col-span-2">
              <input
                type="checkbox"
                checked={bulk.publicUse}
                onChange={(event) =>
                  setBulk((current) => ({ ...current, publicUse: event.target.checked }))
                }
                className="mt-1 h-4 w-4"
              />
              Cleared for public/customer use. Publishing checks this permission for every
              referenced asset.
            </label>
            <p className="text-xs text-ink-600 sm:col-span-2">
              Shared licence: <strong>{metadata.licence}</strong>. You can edit each asset after
              upload. Photos default to a 50 MB limit and SVG to 2 MB.
            </p>
          </div>
        ) : null}

        {incomplete.length > 0 ? (
          <div className="border-amber-200 bg-amber-50 rounded-lg border p-3">
            <p className="text-sm font-semibold text-ink-900">Unfinished uploads on this device</p>
            <ul className="mt-2 space-y-2">
              {incomplete.map((record) => (
                <li
                  key={record.localId}
                  className="flex items-center justify-between gap-3 text-xs"
                >
                  <span className="truncate text-ink-700">
                    {record.name} · {formatBytes(record.sizeBytes)} ·{" "}
                    {Math.round(
                      ((record.uploadedParts.length || 0) / Math.max(1, record.totalParts ?? 1)) *
                        100,
                    )}
                    %
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => void resumeStored(record)}
                  >
                    Resume
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className="space-y-2">
          {tasks.length === 0 ? (
            <p className="rounded-lg border border-dashed border-line bg-surface-muted p-4 text-sm text-ink-600">
              Choose files to upload.
            </p>
          ) : (
            tasks.map((task) => (
              <div
                key={task.localId}
                className="rounded-lg border border-line bg-surface-raised p-3"
              >
                <div className="flex items-start gap-3">
                  <div className="h-14 w-14 shrink-0 overflow-hidden rounded-md border border-line bg-surface-muted">
                    {task.asset?.thumbUrl || task.asset?.url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={task.asset.thumbUrl || task.asset.url}
                        alt=""
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <span className="flex h-full items-center justify-center text-[10px] text-ink-500">
                        {task.status}
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-sm font-semibold text-ink-950">{task.name}</p>
                      <span className="shrink-0 text-[11px] font-medium uppercase text-ink-500">
                        {task.status}
                      </span>
                    </div>
                    <p className="truncate text-xs text-ink-600">
                      {task.file.name} · {formatBytes(task.file.size)}
                    </p>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-muted">
                      <div
                        className="h-full rounded-full bg-brand-700 transition-[width]"
                        style={{ width: `${Math.round(task.progress * 100)}%` }}
                      />
                    </div>
                    {task.error ? <p className="mt-1 text-xs text-red-700">{task.error}</p> : null}
                    {task.warnings?.map((warning) => (
                      <p key={warning.code} className="text-amber-800 mt-1 text-xs">
                        {warning.message}
                      </p>
                    ))}
                    {task.sanitisedRemoved && task.sanitisedRemoved.length > 0 ? (
                      <p className="mt-1 text-xs text-ink-600">
                        SVG cleaned: {task.sanitisedRemoved.join(", ")}.
                      </p>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 flex-col gap-1">
                    {task.status === "failed" || task.status === "cancelled" ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => retryTask(task.localId)}
                      >
                        Retry
                      </Button>
                    ) : null}
                    {task.status !== "ready" &&
                    task.status !== "failed" &&
                    task.status !== "cancelled" ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => void cancel(task.localId)}
                      >
                        Cancel
                      </Button>
                    ) : null}
                    {task.assetId && task.status !== "ready" ? (
                      <a
                        href={`/admin/assets/${task.assetId}`}
                        className="text-center text-[11px] text-brand-800 underline"
                      >
                        Check
                      </a>
                    ) : null}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        <DialogFooter className="flex-wrap">
          <span className="mr-auto text-xs text-ink-600" role="status" aria-live="polite">
            {readyCount}/{tasks.length} ready
          </span>
          <Button
            type="button"
            variant="secondary"
            onClick={togglePause}
            disabled={tasks.length === 0}
          >
            {paused ? "Resume" : "Pause"}
          </Button>
          <Button type="button" onClick={start} disabled={!canStart || starting}>
            {tasks.some((task) => task.status === "processing") ? "Uploading…" : "Start upload"}
          </Button>
          <Button type="button" variant="ghost" onClick={() => handleOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function AssetUploadButton({
  onCompleted,
  defaultKind = "sample_photo",
  fixedKind,
  label = "Upload files",
  replacementAssetId,
  title,
}: {
  onCompleted?: (asset: TemplateAsset) => void;
  defaultKind?: TemplateAsset["kind"];
  fixedKind?: TemplateAsset["kind"];
  label?: string;
  replacementAssetId?: string;
  title?: string;
}) {
  const [open, setOpen] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={inputRef}
        type="file"
        multiple={!replacementAssetId}
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/svg+xml,.svg"
        aria-label={replacementAssetId ? "Choose a replacement file" : "Choose files to upload"}
        className="sr-only"
        onChange={(event) => {
          const picked = Array.from(event.target.files ?? []);
          event.target.value = "";
          if (picked.length === 0) return;
          setFiles(picked);
          setOpen(true);
        }}
      />
      <Button type="button" variant="secondary" onClick={() => inputRef.current?.click()}>
        {label}
      </Button>
      <AssetUploadDialog
        open={open}
        files={files}
        onOpenChange={setOpen}
        {...(onCompleted ? { onCompleted } : {})}
        defaultKind={defaultKind}
        {...(fixedKind ? { fixedKind } : {})}
        {...(replacementAssetId ? { replacementAssetId } : {})}
        {...(title ? { title } : {})}
      />
    </>
  );
}
