"use client";

import { migrateDocument, type PhotoBookDocument } from "@photobook/document";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@photobook/ui";
import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";

import {
  loadProductionCopyData,
  resetProductionCopyRemote,
  type ProductionCopyData,
} from "@/lib/production-copy-client";

const BookViewer = dynamic(
  () => import("@/components/book-viewer/book-viewer").then((module) => module.BookViewer),
  { ssr: false, loading: () => <p className="p-4 text-sm">Loading book preview…</p> },
);

function photoMap(data: ProductionCopyData): Record<string, string | null> {
  return Object.fromEntries(
    data.customerPhotos.map((photo) => [photo.id, photo.unavailable ? null : (photo.url ?? null)]),
  );
}

function CompareContent({ orderId, onClose }: { orderId: string; onClose: () => void }) {
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "error"; message: string }
    | {
        status: "ready";
        data: ProductionCopyData;
        customer: PhotoBookDocument;
        production: PhotoBookDocument | null;
      }
  >({ status: "loading" });
  const [mode, setMode] = useState<"customer" | "production">("customer");

  useEffect(() => {
    let cancelled = false;
    void loadProductionCopyData(orderId)
      .then((data) => {
        if (cancelled) return;
        try {
          const customer = customerDocument(data);
          const production = productionDocument(data);
          setState({ status: "ready", data, customer, production });
        } catch (cause) {
          setState({
            status: "error",
            message: cause instanceof Error ? cause.message : "Could not read this version.",
          });
        }
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        setState({
          status: "error",
          message: cause instanceof Error ? cause.message : "Could not load versions.",
        });
      });
    return () => {
      cancelled = true;
    };
  }, [orderId]);

  const photos = useMemo(() => (state.status === "ready" ? photoMap(state.data) : {}), [state]);

  return (
    <DialogContent className="flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-6xl flex-col overflow-hidden">
      <DialogHeader>
        <DialogTitle>Compare versions</DialogTitle>
        <DialogDescription>
          The customer&apos;s final version is an immutable snapshot. Production edits only ever
          change the separate working copy.
        </DialogDescription>
      </DialogHeader>

      {state.status === "loading" ? (
        <p className="py-12 text-center text-sm text-ink-600">Loading both versions…</p>
      ) : state.status === "error" ? (
        <p
          role="alert"
          className="rounded-md border border-danger/40 bg-red-50 p-3 text-sm text-danger"
        >
          {state.message}
        </p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Compare version">
            <Button
              type="button"
              size="sm"
              role="tab"
              aria-selected={mode === "customer"}
              variant={mode === "customer" ? "primary" : "secondary"}
              onClick={() => setMode("customer")}
            >
              Customer&apos;s final version
            </Button>
            <Button
              type="button"
              size="sm"
              role="tab"
              aria-selected={mode === "production"}
              variant={mode === "production" ? "primary" : "secondary"}
              disabled={!state.production}
              onClick={() => setMode("production")}
            >
              Latest saved production copy
            </Button>
          </div>
          <div className="min-h-0 flex-1 overflow-hidden rounded-xl border border-line bg-surface-muted">
            <BookViewer
              document={mode === "customer" ? state.customer : state.production!}
              photos={photos}
              title={
                mode === "customer" ? "Customer's final version" : "Latest saved production copy"
              }
              onClose={onClose}
            />
          </div>
        </>
      )}

      <DialogFooter>
        <Button type="button" variant="secondary" onClick={onClose}>
          Close
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

function customerDocument(data: ProductionCopyData): PhotoBookDocument {
  // The API stores only documents validated by the shared schema; re-run migration so older
  // snapshot schemas still open in the read-only viewer.
  return migrateDocument(data.customerDocument);
}

function productionDocument(data: ProductionCopyData): PhotoBookDocument | null {
  return data.productionCopy ? migrateDocument(data.productionCopy.document) : null;
}

export function ProductionCompareDialog({
  orderId,
  open,
  onOpenChange,
}: {
  orderId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? <CompareContent orderId={orderId} onClose={() => onOpenChange(false)} /> : null}
    </Dialog>
  );
}

function RevisionsContent({ orderId, onClose }: { orderId: string; onClose: () => void }) {
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "ready"; data: ProductionCopyData }
  >({ status: "loading" });
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loadProductionCopyData(orderId)
      .then((data) => {
        if (!cancelled) setState({ status: "ready", data });
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setState({
            status: "error",
            message: cause instanceof Error ? cause.message : "Could not load revisions.",
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [orderId]);

  async function reset(event: React.FormEvent) {
    event.preventDefault();
    if (busy || reason.trim().length < 2) return;
    if (
      !window.confirm(
        "Reset the production copy to the customer's final version? The current copy is archived read-only.",
      )
    ) {
      return;
    }
    setBusy(true);
    setActionError(null);
    try {
      await resetProductionCopyRemote(orderId, reason.trim());
      window.location.reload();
    } catch (cause) {
      setActionError(
        cause instanceof Error ? cause.message : "Could not reset the production copy.",
      );
      setBusy(false);
    }
  }

  return (
    <DialogContent className="max-w-2xl">
      <DialogHeader>
        <DialogTitle>Revisions &amp; reset</DialogTitle>
        <DialogDescription>
          Every saved canvas change creates an audited revision. Resetting archives the current
          working copy and starts a fresh one from the customer&apos;s immutable snapshot.
        </DialogDescription>
      </DialogHeader>

      {state.status === "loading" ? (
        <p className="py-4 text-sm text-ink-600">Loading revisions…</p>
      ) : state.status === "error" ? (
        <p
          role="alert"
          className="rounded-md border border-danger/40 bg-red-50 p-3 text-sm text-danger"
        >
          {state.message}
        </p>
      ) : (
        <>
          <p className="text-sm text-ink-700">
            Current working revision:{" "}
            <strong>Revision {state.data.productionCopy?.revision ?? 0}</strong>
          </p>
          {state.data.productionCopy?.revisions?.length ? (
            <ol className="max-h-64 space-y-1 overflow-y-auto rounded-lg border border-line bg-surface-muted p-2 text-xs">
              {state.data.productionCopy.revisions.map((revision) => (
                <li key={revision.revision} className="flex flex-wrap gap-x-2 rounded px-2 py-1.5">
                  <span className="font-semibold text-ink-900">Revision {revision.revision}</span>
                  <span className="text-ink-600">
                    {new Date(revision.createdAt).toLocaleString()}
                  </span>
                  <span className="text-ink-700">{revision.note || "No note"}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-ink-600">No canvas revisions yet.</p>
          )}

          <form
            onSubmit={(event) => void reset(event)}
            className="rounded-lg border border-line p-3"
          >
            <h3 className="text-sm font-semibold text-ink-950">Reset to customer&apos;s version</h3>
            <p className="mt-1 text-xs text-ink-600">
              The old working copy remains archived read-only in the audit history.
            </p>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <input
                aria-label="Reset reason"
                placeholder="Reason for reset (required)"
                className="min-h-11 flex-1 rounded-md border border-line bg-surface-raised px-3 text-sm"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                maxLength={200}
              />
              <Button type="submit" variant="secondary" disabled={busy || reason.trim().length < 2}>
                {busy ? "Resetting…" : "Reset production copy"}
              </Button>
            </div>
            {actionError ? (
              <p role="alert" className="mt-2 text-sm text-danger">
                {actionError}
              </p>
            ) : null}
          </form>
        </>
      )}

      <DialogFooter>
        <Button type="button" variant="secondary" onClick={onClose}>
          Close
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

export function ProductionRevisionsDialog({
  orderId,
  open,
  onOpenChange,
}: {
  orderId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? <RevisionsContent orderId={orderId} onClose={() => onOpenChange(false)} /> : null}
    </Dialog>
  );
}
