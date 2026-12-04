"use client";

import { Button, cn } from "@photobook/ui";
import { validateFileForUpload, type ProductRules } from "@photobook/projects";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { publicEnv } from "@/env.public";
import {
  abortUpload,
  completeUpload,
  deletePhoto,
  fetchProject,
  fetchProjectPhotos,
  initUpload,
  listIncompleteUploads,
  retryPhoto,
  signUploadParts,
  type ProjectDetail,
  type ProjectPhoto,
} from "@/lib/project-client";

import { ButtonLink } from "../button-link";
import { useCopy } from "../client-copy";
import { getUploads, removeUpload, saveUpload, type StoredUpload } from "./upload-store";

type TaskStatus = "queued" | "uploading" | "processing" | "failed" | "interrupted";

interface LocalTask {
  localId: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  status: TaskStatus;
  progress: number;
  uploadId?: string;
  photoId?: string;
  partSizeBytes?: number;
  totalParts?: number;
  uploadedParts?: number[];
  error?: string | undefined;
}

class UploadCancelled extends Error {}

const accepted = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"]);

function mimeForFile(file: File): string {
  if (file.type) {
    return file.type.toLowerCase() === "image/jpg" ? "image/jpeg" : file.type.toLowerCase();
  }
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
    default:
      return "image/jpeg";
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function putPart(
  url: string,
  body: Blob,
  mimeType: string,
  onProgress: (loaded: number) => void,
  register: (xhr: XMLHttpRequest) => void,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    register(xhr);
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", mimeType);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(xhr.getResponseHeader("ETag") ?? "");
      } else {
        reject(new Error(`Storage rejected the part (${xhr.status}).`));
      }
    };
    xhr.onerror = () => reject(new Error("The connection dropped while uploading. Retrying…"));
    xhr.onabort = () => reject(new UploadCancelled());
    xhr.ontimeout = () => reject(new Error("The upload timed out."));
    xhr.send(body);
  });
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function UploadFlow({
  projectId,
  rules,
  minimum,
}: {
  projectId: string;
  rules: ProductRules;
  minimum: number;
}) {
  const t = useCopy("upload");
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [project, setProject] = useState<ProjectDetail | null>(null);
  const [photos, setPhotos] = useState<ProjectPhoto[]>([]);
  const photosRef = useRef<ProjectPhoto[]>([]);
  const [tasks, setTasks] = useState<LocalTask[]>([]);
  const tasksRef = useRef<LocalTask[]>([]);
  const blobRef = useRef(new Map<string, Blob>());
  const runningRef = useRef(new Set<string>());
  const cancelledRef = useRef(new Set<string>());
  const xhrRef = useRef(new Map<string, XMLHttpRequest>());
  const waitersRef = useRef<Array<() => void>>([]);
  const pausedRef = useRef(false);
  const onlineRef = useRef(true);
  const [paused, setPaused] = useState(false);
  const [online, setOnline] = useState(true);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [liveLost, setLiveLost] = useState(false);
  const [dragging, setDragging] = useState(false);

  function updateTasks(update: (current: LocalTask[]) => LocalTask[]) {
    const next = update(tasksRef.current);
    tasksRef.current = next;
    setTasks(next);
  }

  function updateTask(localId: string, patch: Partial<LocalTask>) {
    updateTasks((current) =>
      current.map((task) => (task.localId === localId ? { ...task, ...patch } : task)),
    );
  }

  function updatePhotos(update: (current: ProjectPhoto[]) => ProjectPhoto[]) {
    const next = update(photosRef.current);
    photosRef.current = next;
    setPhotos(next);
  }

  function replacePhoto(photo: ProjectPhoto) {
    updatePhotos((current) => {
      const found = current.some((entry) => entry.id === photo.id);
      return found
        ? current.map((entry) => (entry.id === photo.id ? photo : entry))
        : [...current, photo];
    });
  }

  function releaseWaiters() {
    const waiters = waitersRef.current.splice(0);
    for (const waiter of waiters) waiter();
  }

  async function gate(localId: string): Promise<void> {
    while ((pausedRef.current || !onlineRef.current) && !cancelledRef.current.has(localId)) {
      await new Promise<void>((resolve) => waitersRef.current.push(resolve));
    }
    if (cancelledRef.current.has(localId)) throw new UploadCancelled();
  }

  function pump() {
    if (pausedRef.current || !onlineRef.current) return;
    const slots = Math.max(0, rules.upload.fileConcurrency - runningRef.current.size);
    if (slots === 0) return;
    const candidates = tasksRef.current
      .filter((task) => task.status === "queued" && !runningRef.current.has(task.localId))
      .slice(0, slots);
    for (const task of candidates) {
      runningRef.current.add(task.localId);
      void uploadTask(task.localId).finally(() => {
        runningRef.current.delete(task.localId);
        pump();
      });
    }
  }

  async function persist(record: StoredUpload): Promise<void> {
    try {
      await saveUpload(record);
    } catch {
      // Resume is best-effort. The upload must still proceed when storage is blocked.
    }
  }

  async function retryOperation<T>(localId: string, operation: () => Promise<T>): Promise<T> {
    let attempt = 0;
    for (;;) {
      await gate(localId);
      try {
        return await operation();
      } catch (error) {
        if (error instanceof UploadCancelled) throw error;
        const decision = retryDelay(attempt);
        attempt += 1;
        if (!decision.retry) throw error;
        updateTask(localId, { error: error instanceof Error ? error.message : t("uploadError") });
        await delay(decision.delayMs);
      }
    }
  }

  function retryDelay(attempt: number): { retry: boolean; delayMs: number } {
    if (attempt >= rules.upload.retryAttempts) return { retry: false, delayMs: 0 };
    const base = Math.min(rules.upload.retryMaxMs, rules.upload.retryBaseMs * 2 ** attempt);
    const spread = base * rules.upload.retryJitter;
    return {
      retry: true,
      delayMs: Math.max(0, Math.round(base + (Math.random() * 2 - 1) * spread)),
    };
  }

  async function uploadTask(localId: string) {
    const task = tasksRef.current.find((entry) => entry.localId === localId);
    if (!task) return;
    if (cancelledRef.current.has(localId)) return;
    const blob = blobRef.current.get(localId);
    if (!blob) {
      updateTask(localId, {
        status: "interrupted",
        error: t("removeUnavailable"),
      });
      return;
    }

    updateTask(localId, { status: "uploading", error: undefined });
    let uploadId = task.uploadId;
    let photoId = task.photoId;
    let totalParts = task.totalParts ?? Math.ceil(task.sizeBytes / rules.upload.partSizeBytes);
    let partSizeBytes = task.partSizeBytes ?? rules.upload.partSizeBytes;
    let record: StoredUpload | null = null;

    try {
      if (!uploadId) {
        record = {
          localId,
          projectId,
          filename: task.filename,
          mimeType: task.mimeType,
          sizeBytes: task.sizeBytes,
          partSizeBytes,
          totalParts,
          uploadedParts: [],
          blob,
          createdAt: new Date().toISOString(),
        };
        await persist(record);
        const init = await retryOperation(localId, () =>
          initUpload({
            projectId,
            filename: task.filename,
            mimeType: task.mimeType,
            sizeBytes: task.sizeBytes,
            idempotencyKey: `upload-${localId}`,
          }),
        );
        uploadId = init.uploadId;
        photoId = init.photoId;
        totalParts = init.totalParts;
        partSizeBytes = init.partSizeBytes;
        record = {
          ...record,
          uploadId,
          photoId,
          partSizeBytes,
          totalParts,
        };
        await persist(record);
        updateTask(localId, { uploadId, photoId, partSizeBytes, totalParts });
      }

      if (!uploadId || !photoId) throw new Error(t("uploadError"));

      const signed = await retryOperation(localId, () =>
        signUploadParts({
          projectId,
          uploadId: uploadId as string,
          partNumbers: Array.from({ length: totalParts }, (_, index) => index + 1),
        }),
      );
      const urls = new Map(signed.parts.map((part) => [part.partNumber, part.url]));
      const uploaded = new Set(signed.uploadedParts);
      let sentBytes = uploaded.size * partSizeBytes;
      updateTask(localId, {
        uploadedParts: [...uploaded],
        progress: Math.min(0.99, sentBytes / task.sizeBytes),
      });

      for (let partNumber = 1; partNumber <= totalParts; partNumber += 1) {
        if (uploaded.has(partNumber)) continue;
        await gate(localId);
        const offset = (partNumber - 1) * partSizeBytes;
        const partBlob = blob.slice(offset, Math.min(offset + partSizeBytes, blob.size));
        const partAttempt = async () => {
          let url = urls.get(partNumber);
          if (!url) {
            const refreshed = await signUploadParts({
              projectId,
              uploadId: uploadId as string,
              partNumbers: [partNumber],
            });
            url = refreshed.parts.find((part) => part.partNumber === partNumber)?.url;
            if (url) urls.set(partNumber, url);
          }
          if (!url) throw new Error(t("uploadError"));
          await putPart(
            url,
            partBlob,
            task.mimeType,
            (loaded) => {
              const progress = Math.min(0.99, (sentBytes + loaded) / task.sizeBytes);
              updateTask(localId, { progress });
            },
            (xhr) => xhrRef.current.set(localId, xhr),
          );
          xhrRef.current.delete(localId);
        };

        let attempt = 0;
        for (;;) {
          await gate(localId);
          try {
            await partAttempt();
            uploaded.add(partNumber);
            sentBytes += partBlob.size;
            updateTask(localId, {
              progress: Math.min(0.99, sentBytes / task.sizeBytes),
              uploadedParts: [...uploaded],
              error: undefined,
            });
            if (record) {
              record.uploadedParts = [...uploaded];
              await persist(record);
            }
            break;
          } catch (error) {
            if (error instanceof UploadCancelled) throw error;
            const decision = retryDelay(attempt);
            attempt += 1;
            urls.delete(partNumber);
            if (!decision.retry) throw error;
            updateTask(localId, {
              error: error instanceof Error ? error.message : t("uploadError"),
            });
            await delay(decision.delayMs);
          }
        }
      }

      updateTask(localId, { status: "processing", progress: 1, error: undefined });
      const photo = await retryOperation(localId, () =>
        completeUpload({ projectId, uploadId: uploadId as string, parts: [] }),
      );
      replacePhoto(photo);
      await removeUpload(localId).catch(() => undefined);
      blobRef.current.delete(localId);
      updateTasks((current) => current.filter((entry) => entry.localId !== localId));
    } catch (error) {
      if (error instanceof UploadCancelled || cancelledRef.current.has(localId)) return;
      updateTask(localId, {
        status: "failed",
        error: error instanceof Error ? error.message : t("uploadError"),
      });
    } finally {
      xhrRef.current.delete(localId);
    }
  }

  async function addFiles(files: File[]) {
    if (files.length === 0) return;
    setNotice(null);
    const currentCount =
      photosRef.current.length + tasksRef.current.filter((task) => !task.photoId).length;
    const nextTasks: LocalTask[] = [];
    let count = currentCount;
    let rejection: string | null = null;

    for (const file of files) {
      const mimeType = mimeForFile(file);
      const validation = validateFileForUpload(
        { sizeBytes: file.size, mimeType, currentPhotoCount: count },
        rules,
      );
      if (validation) {
        rejection = validation;
        continue;
      }
      if (!accepted.has(mimeType)) {
        rejection = t("unsupported");
        continue;
      }
      const localId = crypto.randomUUID();
      const task: LocalTask = {
        localId,
        filename: file.name || "photo",
        mimeType,
        sizeBytes: file.size,
        status: "queued",
        progress: 0,
      };
      nextTasks.push(task);
      blobRef.current.set(localId, file);
      count += 1;
      await persist({
        localId,
        projectId,
        filename: task.filename,
        mimeType,
        sizeBytes: file.size,
        partSizeBytes: rules.upload.partSizeBytes,
        totalParts: Math.ceil(file.size / rules.upload.partSizeBytes),
        uploadedParts: [],
        blob: file,
        createdAt: new Date().toISOString(),
      });
    }

    if (rejection) {
      setNotice(
        files.length === 1 && files[0] && files[0].size > rules.upload.maxFileBytes
          ? t("tooLarge", { max: Math.floor(rules.upload.maxFileBytes / (1024 * 1024)) })
          : currentCount >= rules.upload.maxPhotos
            ? t("limitReached", { max: rules.upload.maxPhotos })
            : rejection,
      );
    }
    if (nextTasks.length > 0) {
      updateTasks((current) => [...nextTasks, ...current]);
      setTimeout(pump, 0);
    }
  }

  async function removeTask(task: LocalTask) {
    const name = task.filename;
    if (!window.confirm(t("removeConfirm", { name }))) return;
    cancelledRef.current.add(task.localId);
    xhrRef.current.get(task.localId)?.abort();
    try {
      if (task.photoId) {
        await deletePhoto(task.photoId);
        updatePhotos((current) => current.filter((photo) => photo.id !== task.photoId));
      } else if (task.uploadId) {
        await abortUpload(projectId, task.uploadId);
      }
      await removeUpload(task.localId).catch(() => undefined);
      blobRef.current.delete(task.localId);
      updateTasks((current) => current.filter((entry) => entry.localId !== task.localId));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : t("uploadError"));
    }
  }

  async function removeServerPhoto(photo: ProjectPhoto) {
    if (!window.confirm(t("removeConfirm", { name: photo.filename }))) return;
    try {
      await deletePhoto(photo.id);
      const task = tasksRef.current.find((entry) => entry.photoId === photo.id);
      if (task) {
        cancelledRef.current.add(task.localId);
        xhrRef.current.get(task.localId)?.abort();
        await removeUpload(task.localId).catch(() => undefined);
        blobRef.current.delete(task.localId);
        updateTasks((current) => current.filter((entry) => entry.localId !== task.localId));
      }
      updatePhotos((current) => current.filter((entry) => entry.id !== photo.id));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : t("uploadError"));
    }
  }

  function retryTask(task: LocalTask) {
    cancelledRef.current.delete(task.localId);
    updateTask(task.localId, { status: "queued", error: undefined });
    setTimeout(pump, 0);
  }

  async function retryProcessing(photo: ProjectPhoto) {
    try {
      const updated = await retryPhoto(photo.id);
      replacePhoto(updated);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : t("processingUnavailable"));
    }
  }

  const readyCount = photos.filter(
    (photo) => photo.state === "ready" || photo.state === "warning",
  ).length;
  const remaining = Math.max(0, minimum - readyCount);
  const taskByPhoto = useMemo(() => {
    const map = new Map<string, LocalTask>();
    for (const task of tasks) {
      if (task.photoId) map.set(task.photoId, task);
    }
    return map;
  }, [tasks]);
  const localOnly = tasks;
  const visiblePhotos = useMemo(
    () => photos.filter((photo) => !taskByPhoto.has(photo.id)),
    [photos, taskByPhoto],
  );
  const activeCount = tasks.filter(
    (task) => task.status === "uploading" || task.status === "queued",
  ).length;

  useEffect(() => {
    let cancelled = false;
    onlineRef.current = navigator.onLine;
    queueMicrotask(() => {
      if (!cancelled) setOnline(navigator.onLine);
    });

    async function load() {
      try {
        const [loadedProject, loadedPhotos, sessions, records] = await Promise.all([
          fetchProject(projectId),
          fetchProjectPhotos(projectId),
          listIncompleteUploads(projectId),
          getUploads(projectId).catch(() => []),
        ]);
        if (cancelled) return;
        setProject(loadedProject);
        updatePhotos(() => loadedPhotos);

        const recordsByUpload = new Map(
          records.filter((record) => record.uploadId).map((record) => [record.uploadId, record]),
        );
        const sessionIds = new Set(sessions.map((session) => session.uploadId));
        const restored: LocalTask[] = [];

        for (const session of sessions) {
          const record = recordsByUpload.get(session.uploadId);
          if (record) {
            blobRef.current.set(record.localId, record.blob);
            restored.push({
              localId: record.localId,
              filename: session.filename,
              mimeType: record.mimeType,
              sizeBytes: session.sizeBytes,
              status: "queued",
              progress: Math.min(0.99, session.uploadedParts.length / session.totalParts),
              uploadId: session.uploadId,
              photoId: session.photoId,
              partSizeBytes: session.partSizeBytes,
              totalParts: session.totalParts,
              uploadedParts: session.uploadedParts,
            });
          } else {
            restored.push({
              localId: `missing-${session.uploadId}`,
              filename: session.filename,
              mimeType: "image/jpeg",
              sizeBytes: session.sizeBytes,
              status: "interrupted",
              progress: Math.min(0.99, session.uploadedParts.length / session.totalParts),
              uploadId: session.uploadId,
              photoId: session.photoId,
              partSizeBytes: session.partSizeBytes,
              totalParts: session.totalParts,
              uploadedParts: session.uploadedParts,
              error: t("removeUnavailable"),
            });
          }
        }

        for (const record of records) {
          if (!record.uploadId) {
            blobRef.current.set(record.localId, record.blob);
            restored.push({
              localId: record.localId,
              filename: record.filename,
              mimeType: record.mimeType,
              sizeBytes: record.sizeBytes,
              status: "queued",
              progress: 0,
              totalParts: record.totalParts,
              partSizeBytes: record.partSizeBytes,
            });
          } else if (!sessionIds.has(record.uploadId)) {
            await removeUpload(record.localId).catch(() => undefined);
          }
        }

        updateTasks((current) => {
          const map = new Map(current.map((task) => [task.localId, task]));
          for (const task of restored) {
            if (!map.has(task.localId)) map.set(task.localId, task);
          }
          return [...map.values()];
        });
        setLoading(false);
        setTimeout(pump, 0);
      } catch (error) {
        if (cancelled) return;
        setLoadError(error instanceof Error ? error.message : t("loadError"));
        setLoading(false);
      }
    }

    void load();

    const onOnline = () => {
      onlineRef.current = true;
      setOnline(true);
      releaseWaiters();
      pump();
    };
    const onOffline = () => {
      onlineRef.current = false;
      setOnline(false);
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      cancelled = true;
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
    // The loader must run once per project. Upload helpers read live refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  useEffect(() => {
    let source: EventSource | null = null;
    let poll: ReturnType<typeof setInterval> | null = null;
    let closed = false;

    const startPolling = () => {
      if (poll || closed) return;
      const refresh = () => {
        fetchProjectPhotos(projectId)
          .then((items) => {
            if (!closed) updatePhotos(() => items);
          })
          .catch(() => undefined);
      };
      refresh();
      poll = setInterval(refresh, 3_000);
    };

    const stopPolling = () => {
      if (poll) {
        clearInterval(poll);
        poll = null;
      }
    };

    if (typeof EventSource === "undefined") {
      queueMicrotask(() => {
        if (!closed) setLiveLost(true);
      });
      startPolling();
    } else {
      source = new EventSource(
        `${publicEnv.NEXT_PUBLIC_API_URL.replace(/\/$/, "")}/v1/projects/${projectId}/events`,
        { withCredentials: true },
      );
      source.addEventListener("photos", (event) => {
        try {
          const payload = JSON.parse((event as MessageEvent<string>).data) as {
            photos: ProjectPhoto[];
          };
          updatePhotos(() => payload.photos);
          setLiveLost(false);
        } catch {
          // Ignore malformed frames; the next snapshot will arrive shortly.
        }
      });
      source.onopen = () => {
        setLiveLost(false);
        stopPolling();
      };
      source.onerror = () => {
        setLiveLost(true);
        startPolling();
      };
    }

    return () => {
      closed = true;
      stopPolling();
      source?.close();
    };
  }, [projectId]);

  useEffect(() => {
    function onPaste(event: ClipboardEvent) {
      const files = Array.from(event.clipboardData?.files ?? []);
      if (files.length > 0) {
        event.preventDefault();
        void addFiles(files);
      }
    }
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (loading) {
    return (
      <div className="mx-auto max-w-7xl px-gutter py-16">
        <div className="h-10 w-64 animate-pulse rounded bg-surface-muted" />
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="aspect-[4/3] animate-pulse rounded-xl bg-surface-muted" />
          ))}
        </div>
      </div>
    );
  }

  if (loadError || !project) {
    return (
      <div className="mx-auto max-w-3xl px-gutter py-16">
        <div className="rounded-xl border border-line bg-surface-raised p-8 text-center shadow-soft">
          <h1 className="font-serif text-3xl font-semibold text-ink-950">{t("notFoundTitle")}</h1>
          <p className="mx-auto mt-3 max-w-prose text-sm leading-relaxed text-ink-700">
            {loadError ?? t("notFoundBody")}
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Button type="button" variant="secondary" onClick={() => window.location.reload()}>
              {t("retryLoad")}
            </Button>
            <ButtonLink href="/projects" variant="ghost">
              {t("myProjects")}
            </ButtonLink>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-gutter pb-36 pt-10 sm:pt-16 lg:pb-16">
      <nav aria-label={t("stepsLabel")} className="mb-8">
        <ol className="flex flex-wrap items-center gap-x-6 gap-y-3 text-sm">
          <li className="flex items-center gap-2 text-ink-500">
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand-100 text-xs font-semibold text-brand-800">
              1
            </span>
            {t("stepConfig")}
          </li>
          <li className="flex items-center gap-2 font-semibold text-ink-950" aria-current="step">
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand-700 text-xs font-semibold text-white">
              2
            </span>
            {t("stepPhotos")}
          </li>
          <li className="flex items-center gap-2 text-ink-500">
            <span className="flex h-7 w-7 items-center justify-center rounded-full border border-line bg-surface-raised text-xs font-semibold">
              3
            </span>
            {t("stepMode")}
          </li>
        </ol>
      </nav>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
        <div className="min-w-0">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold uppercase tracking-[0.22em] text-brand-700">
                {t("eyebrow")}
              </p>
              <h1 className="mt-3 font-serif text-4xl font-semibold leading-tight text-ink-950 sm:text-5xl">
                {t("title")}
              </h1>
              <p className="mt-4 text-base leading-relaxed text-ink-700">
                {t("body", { minimum })}
              </p>
            </div>
            <div className="rounded-lg border border-line bg-surface-raised px-4 py-3 shadow-soft">
              <p className="text-sm font-semibold text-ink-950">
                {t("readyCount", { count: readyCount, minimum })}
              </p>
              <p className="mt-1 text-xs text-ink-600">
                {remaining > 0 ? t("needMore", { count: remaining }) : t("readyToContinue")}
              </p>
            </div>
          </div>

          {!online ? (
            <div
              role="status"
              className="mt-6 rounded-lg border border-amber/40 bg-amber/10 px-4 py-3 text-sm text-ink-800"
            >
              {t("offline")}
            </div>
          ) : null}
          {liveLost ? (
            <div
              role="status"
              className="mt-6 rounded-lg border border-line bg-surface-muted px-4 py-3 text-sm text-ink-700"
            >
              {t("connectionLost")}
            </div>
          ) : null}
          {notice ? (
            <div
              role="alert"
              className="mt-6 flex items-start justify-between gap-4 rounded-lg border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger"
            >
              <span>{notice}</span>
              <button
                type="button"
                className="font-semibold underline underline-offset-4"
                onClick={() => setNotice(null)}
              >
                {t("cancel")}
              </button>
            </div>
          ) : null}

          <div
            className={cn(
              "mt-8 rounded-xl border-2 border-dashed p-6 text-center transition-colors sm:p-10",
              dragging
                ? "border-brand-500 bg-brand-50"
                : "border-line bg-surface-raised hover:border-brand-300",
            )}
            onDragEnter={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={(event) => {
              event.preventDefault();
              setDragging(false);
            }}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              void addFiles(Array.from(event.dataTransfer.files));
            }}
          >
            <p className="font-serif text-2xl font-semibold text-ink-950">{t("dropTitle")}</p>
            <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-ink-600">
              {t("dropBody", { max: Math.floor(rules.upload.maxFileBytes / (1024 * 1024)) })}
            </p>
            <div className="mt-5 flex flex-col justify-center gap-3 sm:flex-row">
              <Button type="button" onClick={() => inputRef.current?.click()}>
                {t("choose")}
              </Button>
              <label className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-md border border-line bg-surface-raised px-4 text-sm font-medium text-ink-950 focus-within:ring-2 focus-within:ring-brand-600 hover:bg-surface-muted">
                {t("camera")}
                <input
                  className="sr-only"
                  type="file"
                  accept="image/*"
                  capture="environment"
                  aria-label={t("camera")}
                  onChange={(event) => {
                    void addFiles(Array.from(event.target.files ?? []));
                    event.target.value = "";
                  }}
                />
              </label>
            </div>
            <input
              ref={inputRef}
              className="sr-only"
              type="file"
              accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
              multiple
              aria-label={t("choose")}
              onChange={(event) => {
                void addFiles(Array.from(event.target.files ?? []));
                event.target.value = "";
              }}
            />
            <p className="mt-4 text-xs text-ink-500">{t("pasteHint")}</p>
          </div>

          <section className="mt-10" aria-labelledby="photo-list-heading">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2
                id="photo-list-heading"
                className="font-serif text-2xl font-semibold text-ink-950"
              >
                {t("allPhotos")}
              </h2>
              <div className="flex items-center gap-2">
                {activeCount > 0 ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      const next = !pausedRef.current;
                      pausedRef.current = next;
                      setPaused(next);
                      if (!next) {
                        releaseWaiters();
                        pump();
                      }
                    }}
                  >
                    {paused ? t("resume") : t("pause")}
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => inputRef.current?.click()}
                >
                  {t("addMore")}
                </Button>
              </div>
            </div>

            {localOnly.length === 0 && visiblePhotos.length === 0 ? (
              <div className="mt-5 rounded-xl border border-line bg-surface-muted px-6 py-10 text-center">
                <p className="font-serif text-xl font-semibold text-ink-950">{t("emptyTitle")}</p>
                <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-ink-700">
                  {t("emptyBody")}
                </p>
              </div>
            ) : (
              <ul className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
                {localOnly.map((task) => (
                  <li key={task.localId}>
                    <TaskCard
                      task={task}
                      onRemove={() => void removeTask(task)}
                      onRetry={() => retryTask(task)}
                    />
                  </li>
                ))}
                {visiblePhotos.map((photo) => (
                  <li key={photo.id}>
                    <PhotoCard
                      photo={photo}
                      sizeKey={project.productConfig?.size ?? null}
                      onRemove={() => void removeServerPhoto(photo)}
                      onRetry={() => void retryProcessing(photo)}
                    />
                  </li>
                ))}
              </ul>
            )}
          </section>

          <div className="mt-8 flex flex-wrap gap-3 lg:hidden">
            <ButtonLink href="/projects" variant="ghost">
              {t("myProjects")}
            </ButtonLink>
          </div>
        </div>

        <aside className="hidden lg:sticky lg:top-28 lg:block">
          <UploadSummary
            project={project}
            readyCount={readyCount}
            minimum={minimum}
            paused={paused}
            activeCount={activeCount}
            onContinue={() => router.push(`/projects/${projectId}/mode`)}
          />
        </aside>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface-raised/95 px-4 py-3 shadow-lift backdrop-blur lg:hidden">
        <div className="mx-auto flex max-w-3xl items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-ink-950">
              {t("readyCount", { count: readyCount, minimum })}
            </p>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-muted">
              <div
                className="h-full rounded-full bg-brand-600 transition-[width]"
                style={{ width: `${Math.min(100, (readyCount / minimum) * 100)}%` }}
              />
            </div>
          </div>
          <Button
            type="button"
            disabled={remaining > 0}
            onClick={() => router.push(`/projects/${projectId}/mode`)}
          >
            {t("continue")}
          </Button>
        </div>
      </div>
    </div>
  );
}

function UploadSummary({
  project,
  readyCount,
  minimum,
  paused,
  activeCount,
  onContinue,
}: {
  project: ProjectDetail;
  readyCount: number;
  minimum: number;
  paused: boolean;
  activeCount: number;
  onContinue: () => void;
}) {
  const t = useCopy("upload");
  const remaining = Math.max(0, minimum - readyCount);
  return (
    <div className="rounded-xl border border-line bg-surface-raised p-5 shadow-book">
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand-700">
        {project.template?.name ?? t("allPhotos")}
      </p>
      <div className="mt-4 flex items-end gap-2">
        <span className="font-serif text-4xl font-semibold text-ink-950">{readyCount}</span>
        <span className="pb-1 text-sm text-ink-600">/ {minimum}</span>
      </div>
      <p className="mt-1 text-sm leading-relaxed text-ink-700">
        {remaining > 0 ? t("needMore", { count: remaining }) : t("readyToContinue")}
      </p>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface-muted">
        <div
          className="h-full rounded-full bg-brand-600 transition-[width]"
          style={{ width: `${Math.min(100, (readyCount / minimum) * 100)}%` }}
        />
      </div>
      {activeCount > 0 ? (
        <p className="mt-3 text-xs text-ink-600">{paused ? t("paused") : t("serverProcessing")}</p>
      ) : null}
      <Button
        type="button"
        size="lg"
        className="mt-5 w-full"
        disabled={remaining > 0}
        onClick={onContinue}
      >
        {t("continue")}
      </Button>
      <ButtonLink href="/projects" variant="ghost" size="sm" className="mt-2 w-full">
        {t("myProjects")}
      </ButtonLink>
    </div>
  );
}

function TaskCard({
  task,
  onRemove,
  onRetry,
}: {
  task: LocalTask;
  onRemove: () => void;
  onRetry: () => void;
}) {
  const t = useCopy("upload");
  const label =
    task.status === "failed"
      ? t("failed")
      : task.status === "interrupted"
        ? t("warning")
        : task.status === "processing"
          ? t("processing")
          : task.status === "uploading"
            ? t("uploading")
            : t("queued");
  return (
    <article className="overflow-hidden rounded-lg border border-line bg-surface-raised shadow-soft">
      <div className="relative flex aspect-[4/3] items-center justify-center bg-surface-muted">
        <span className="px-3 text-center font-serif text-sm text-ink-600">{task.filename}</span>
        {task.status === "uploading" ? (
          <div className="absolute inset-x-0 bottom-0 h-1.5 bg-ink-950/10">
            <div
              className="h-full bg-brand-600 transition-[width]"
              style={{ width: `${Math.round(task.progress * 100)}%` }}
            />
          </div>
        ) : null}
      </div>
      <div className="space-y-2 p-3">
        <div className="flex items-start justify-between gap-2">
          <p className="min-w-0 truncate text-xs font-medium text-ink-800">{task.filename}</p>
          <span className="shrink-0 text-[0.65rem] uppercase tracking-[0.12em] text-ink-500">
            {formatBytes(task.sizeBytes)}
          </span>
        </div>
        <p
          className={cn(
            "text-xs font-medium",
            task.status === "failed" || task.status === "interrupted"
              ? "text-danger"
              : "text-ink-600",
          )}
        >
          {label}
          {task.status === "uploading" ? ` ${Math.round(task.progress * 100)}%` : ""}
        </p>
        {task.error ? <p className="text-xs leading-relaxed text-danger">{task.error}</p> : null}
        <div className="flex flex-wrap gap-2 pt-1">
          {task.status === "failed" ? (
            <Button type="button" size="sm" variant="secondary" onClick={onRetry}>
              {t("retryUpload")}
            </Button>
          ) : null}
          <button
            type="button"
            className="inline-flex min-h-9 items-center text-xs font-semibold text-ink-600 underline underline-offset-4 hover:text-ink-950"
            onClick={onRemove}
          >
            {t("remove")}
          </button>
        </div>
      </div>
    </article>
  );
}

function PhotoCard({
  photo,
  sizeKey,
  onRemove,
  onRetry,
}: {
  photo: ProjectPhoto;
  sizeKey: string | null;
  onRemove: () => void;
  onRetry: () => void;
}) {
  const t = useCopy("upload");
  const state = photo.state;
  const statusText =
    state === "ready"
      ? t("ready")
      : state === "warning"
        ? t("warning")
        : state === "failed"
          ? t("failed")
          : state === "processing"
            ? t("processing")
            : t("uploading");
  const chosenDpi = sizeKey ? photo.dpi?.[sizeKey] : Object.values(photo.dpi ?? {})[0];

  return (
    <article className="group overflow-hidden rounded-lg border border-line bg-surface-raised shadow-soft">
      <div className="relative aspect-[4/3] bg-surface-muted">
        {photo.thumbUrl || photo.previewUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={photo.thumbUrl ?? photo.previewUrl ?? ""}
            alt={t("photoAlt", { name: photo.filename })}
            className="h-full w-full object-cover"
            loading="lazy"
          />
        ) : (
          <div className="flex h-full items-center justify-center px-3 text-center font-serif text-sm text-ink-600">
            {photo.filename}
          </div>
        )}
        {state === "uploading" || state === "processing" ? (
          <div className="absolute inset-0 flex items-center justify-center bg-ink-950/45">
            <div className="rounded-full bg-surface-raised px-3 py-1 text-xs font-semibold text-ink-900">
              {state === "processing" ? t("processing") : t("uploading")}
            </div>
          </div>
        ) : null}
      </div>
      <div className="space-y-2 p-3">
        <div className="flex items-start justify-between gap-2">
          <p className="min-w-0 truncate text-xs font-medium text-ink-800">{photo.filename}</p>
          <span
            className={cn(
              "shrink-0 rounded-full px-2 py-0.5 text-[0.6rem] font-semibold uppercase tracking-[0.1em]",
              state === "ready" && "bg-success/10 text-success",
              state === "warning" && "bg-amber/10 text-amber",
              state === "failed" && "bg-danger/10 text-danger",
              (state === "uploading" || state === "processing") && "bg-surface-muted text-ink-600",
            )}
          >
            {statusText}
          </span>
        </div>
        {chosenDpi ? (
          <p className="text-[0.7rem] text-ink-500">
            {t("dpi", { dpi: chosenDpi.dpi })} · {photo.width} × {photo.height}
          </p>
        ) : null}
        {photo.warnings.length > 0 ? (
          <ul className="space-y-1 text-[0.7rem] leading-relaxed text-amber">
            {photo.warnings.slice(0, 2).map((warning) => (
              <li key={warning.code}>{warning.message}</li>
            ))}
          </ul>
        ) : null}
        {photo.failureReason ? (
          <p className="text-[0.7rem] leading-relaxed text-danger">{photo.failureReason}</p>
        ) : null}
        <div className="flex flex-wrap gap-2 pt-1">
          {state === "failed" ? (
            <Button type="button" size="sm" variant="secondary" onClick={onRetry}>
              {t("retry")}
            </Button>
          ) : null}
          <button
            type="button"
            className="inline-flex min-h-9 items-center text-xs font-semibold text-ink-600 underline underline-offset-4 hover:text-ink-950"
            onClick={onRemove}
            aria-label={t("removePhoto", { name: photo.filename })}
          >
            {t("remove")}
          </button>
        </div>
      </div>
    </article>
  );
}
