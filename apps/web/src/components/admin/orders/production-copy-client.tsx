"use client";

import { migrateDocument, type PhotoBookDocument } from "@photobook/document";
import { Button, Card } from "@photobook/ui";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";

import { EditorRoot } from "@/components/editor/editor-root";
import {
  createProductionCopyRemote,
  loadProductionCopyData,
  type ProductionCopyData,
} from "@/lib/production-copy-client";

const BookViewer = dynamic(
  () => import("@/components/book-viewer/book-viewer").then((m) => m.BookViewer),
  { ssr: false, loading: () => <p className="p-4 text-sm">Loading preview…</p> },
);

export function ProductionCopyClient({ orderId }: { orderId: string }) {
  const [data, setData] = useState<ProductionCopyData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showViewer, setShowViewer] = useState(false);

  const reload = useCallback(async () => {
    try {
      const fresh = await loadProductionCopyData(orderId);
      setData(fresh);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load the production copy.");
    }
  }, [orderId]);

  useEffect(() => {
    let cancelled = false;
    void loadProductionCopyData(orderId)
      .then((fresh) => {
        if (cancelled) return;
        setData(fresh);
        setError(null);
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        setError(cause instanceof Error ? cause.message : "Could not load the production copy.");
      });
    return () => {
      cancelled = true;
    };
  }, [orderId]);

  const customerDocument = useMemo<PhotoBookDocument | null>(() => {
    if (!data) return null;
    try {
      return migrateDocument(data.customerDocument);
    } catch {
      return null;
    }
  }, [data]);

  const photoMap = useMemo(
    () =>
      Object.fromEntries(
        (data?.customerPhotos ?? []).map((photo) => [
          photo.id,
          photo.unavailable ? null : (photo.url ?? null),
        ]),
      ) as Record<string, string | null>,
    [data],
  );

  if (!data) {
    return error ? (
      <Card className="p-5">
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
        <Link
          className="mt-4 inline-flex min-h-11 items-center rounded-md border border-line px-3 text-sm"
          href={`/admin/orders/${orderId}`}
        >
          Back to order
        </Link>
      </Card>
    ) : (
      <p className="text-sm text-ink-600">Loading production copy…</p>
    );
  }

  if (data.productionCopy) {
    // The editor is full-screen and must not inherit the admin page's spacing or layout box.
    return typeof document === "undefined"
      ? null
      : createPortal(<EditorRoot productionOrderId={orderId} />, document.body);
  }

  async function createAndOpen() {
    setBusy(true);
    setActionError(null);
    try {
      await createProductionCopyRemote(orderId);
      await reload();
      setBusy(false);
    } catch (cause) {
      setActionError(
        cause instanceof Error ? cause.message : "Could not create the production copy.",
      );
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      {error ? (
        <p role="alert" className="rounded border border-danger/40 p-3 text-sm text-danger">
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2 print:hidden">
        <Link
          className="inline-flex min-h-11 items-center rounded-md border border-line px-3 text-sm"
          href={`/admin/orders/${orderId}`}
        >
          Back to order
        </Link>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => setShowViewer((value) => !value)}
        >
          {showViewer ? "Close customer's final version" : "Open customer's final version"}
        </Button>
      </div>

      <p
        role="status"
        className="rounded-lg border border-brand-300 bg-brand-50 p-3 text-sm font-medium"
      >
        Customer&apos;s final version, order {data.orderCode} · no production copy created yet
      </p>

      <Card className="p-5">
        <h2 className="font-serif text-xl font-semibold text-ink-950">
          Build the production copy on the visual canvas
        </h2>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ink-700">
          Create a separate working copy from the customer&apos;s immutable snapshot, then open it
          in the full book editor. Use layouts, photo adjustments, text, backgrounds and stickers
          for production touch-ups. The customer&apos;s project and final version stay untouched.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button type="button" disabled={busy} onClick={() => void createAndOpen()}>
            {busy ? "Creating production copy…" : "Create production copy & open canvas editor"}
          </Button>
          <span className="text-xs text-ink-600">
            Admin edits require a recent two-factor step-up. Designers can create and edit the copy
            too.
          </span>
        </div>
        {actionError ? (
          <p
            role="alert"
            className="mt-3 rounded-md border border-danger/40 bg-red-50 p-3 text-sm text-danger"
          >
            {actionError}
          </p>
        ) : null}
      </Card>

      {showViewer && customerDocument ? (
        <Card className="p-4">
          <h2 className="font-serif text-xl font-semibold">
            Customer&apos;s final version (read-only snapshot)
          </h2>
          <p className="mt-1 text-xs text-ink-600">
            This immutable snapshot is never edited or saved by production work.
          </p>
          <div className="mt-3 h-[70vh] overflow-hidden rounded-xl border border-line">
            <BookViewer
              document={customerDocument}
              photos={photoMap}
              title="Customer's final version"
              onClose={() => setShowViewer(false)}
            />
          </div>
        </Card>
      ) : null}

      {data.customerPhotos.length ? (
        <Card className="p-4">
          <h2 className="font-serif text-lg font-semibold">Snapshot photos</h2>
          <p className="mt-1 text-xs text-ink-600">
            Shared read-only into production through short-lived signed URLs. The canvas is the only
            place to edit the working copy.
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {data.customerPhotos.map((photo) => (
              <figure key={photo.id} className="rounded border border-line p-2">
                {photo.url && !photo.unavailable ? (
                  // eslint-disable-next-line @next/next/no-img-element -- signed short-lived storage URL
                  <img
                    src={photo.url}
                    alt="Snapshot preview"
                    className="aspect-square w-full rounded object-cover"
                  />
                ) : (
                  <div className="flex aspect-square items-center justify-center rounded bg-surface-muted p-2 text-center text-xs text-ink-600">
                    Photo no longer available — removed by retention policy.
                  </div>
                )}
              </figure>
            ))}
          </div>
        </Card>
      ) : null}
    </div>
  );
}
