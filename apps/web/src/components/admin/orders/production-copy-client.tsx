"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { PhotoBookDocument } from "@photobook/document";
import { Button, Card } from "@photobook/ui";

import { adminOrderRequest } from "@/lib/admin-orders-client";

const BookViewer = dynamic(
  () => import("@/components/book-viewer/book-viewer").then((m) => m.BookViewer),
  { ssr: false, loading: () => <p className="p-4 text-sm">Loading preview…</p> },
);

type Dict = Record<string, unknown>;
const asDict = (v: unknown): Dict => (v && typeof v === "object" ? (v as Dict) : {});
const str = (v: unknown) => (typeof v === "string" ? v : "");

export function ProductionCopyClient({ orderId }: { orderId: string }) {
  const [data, setData] = useState<Dict | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<"customer" | "production" | "compare">("customer");
  const [draft, setDraft] = useState("");
  const [reason, setReason] = useState("");
  const [showViewer, setShowViewer] = useState(false);

  const load = useCallback(async () => {
    const r = await adminOrderRequest<Dict>(`/v1/admin/orders/${orderId}/production-copy`);
    if (!r.ok || !r.data) setError(r.detail);
    else {
      setData(r.data);
      setError(null);
      const copy = asDict(r.data.productionCopy);
      if (Object.keys(copy).length) setDraft(JSON.stringify(copy.document, null, 2));
      else if (!asDict(r.data.customerDocument)) setDraft("");
    }
  }, [orderId]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load remote production copy on mount
    void load();
  }, [load]);

  async function mutate(
    success: string,
    fn: () => Promise<{ ok: boolean; detail: string | null }>,
  ) {
    setBusy(true);
    setError(null);
    setNotice(null);
    const r = await fn();
    if (!r.ok) setError(r.detail);
    else {
      setNotice(success);
      await load();
    }
    setBusy(false);
  }

  if (!data)
    return error ? (
      <p role="alert" className="text-danger">
        {error}
      </p>
    ) : (
      <p>Loading production copy…</p>
    );
  const copy = asDict(data.productionCopy);
  const hasCopy = Boolean(copy.id);
  const code = str(data.orderCode);
  const photos = Array.isArray(data.customerPhotos) ? (data.customerPhotos as Dict[]) : [];
  const customerDoc = asDict(data.customerDocument);
  const photoMap = Object.fromEntries(
    photos.map((photo) => [str(photo.id), str(photo.url) || null]),
  ) as Record<string, string | null>;
  let productionDoc: Dict | null = null;
  if (hasCopy) {
    try {
      const parsed = JSON.parse(draft) as unknown;
      if (parsed && typeof parsed === "object") productionDoc = parsed as Dict;
    } catch {
      productionDoc = null;
    }
  }

  return (
    <div className="space-y-5">
      {error ? (
        <p role="alert" className="rounded border border-danger/40 p-3 text-sm text-danger">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="rounded border border-brand-300 bg-brand-50 p-3 text-sm">
          {notice}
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
          variant={mode === "customer" ? "primary" : "secondary"}
          onClick={() => setMode("customer")}
        >
          Customer's final version
        </Button>
        <Button
          type="button"
          size="sm"
          variant={mode === "production" ? "primary" : "secondary"}
          onClick={() => setMode("production")}
        >
          Production copy
        </Button>
        <Button
          type="button"
          size="sm"
          variant={mode === "compare" ? "primary" : "secondary"}
          onClick={() => setMode("compare")}
        >
          Before / after
        </Button>
      </div>

      <p
        role="status"
        className="rounded-lg border border-brand-300 bg-brand-50 p-3 text-sm font-medium"
      >
        {hasCopy ? `Production copy for order ${code}` : `Customer's final version, order ${code}`}
      </p>

      {mode === "customer" || mode === "compare" ? (
        <Card className="p-4">
          <h2 className="font-serif text-xl font-semibold">
            Customer's final version (read-only snapshot)
          </h2>
          <p className="mt-1 text-xs text-ink-600">
            This immutable snapshot is never edited or saved by production work.
          </p>
          <PhotoStrip photos={photos} />
          {Array.isArray(customerDoc.spreads) ? (
            <div className="mt-3">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setShowViewer((v) => !v)}
              >
                {showViewer ? "Close read-only book viewer" : "Open read-only book viewer"}
              </Button>
              {showViewer ? (
                <div className="mt-3 h-[70vh] overflow-hidden rounded-xl border border-line">
                  <BookViewer
                    document={customerDoc as unknown as PhotoBookDocument}
                    photos={photoMap}
                    title="Customer's final version"
                    onClose={() => setShowViewer(false)}
                  />
                </div>
              ) : null}
            </div>
          ) : null}
          <pre className="mt-3 max-h-80 overflow-auto rounded bg-surface-muted p-3 text-xs">
            {JSON.stringify(customerDoc, null, 2)}
          </pre>
        </Card>
      ) : null}

      {mode === "production" || mode === "compare" ? (
        <Card className="p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-serif text-xl font-semibold">Production working copy</h2>
            {productionDoc && Array.isArray(productionDoc.spreads) ? (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setShowViewer((v) => !v)}
              >
                {showViewer ? "Close working-copy viewer" : "Open working-copy viewer"}
              </Button>
            ) : null}
          </div>
          {productionDoc && showViewer && Array.isArray(productionDoc.spreads) ? (
            <div className="mt-3 h-[70vh] overflow-hidden rounded-xl border border-line">
              <BookViewer
                document={productionDoc as unknown as PhotoBookDocument}
                photos={photoMap}
                title="Production copy"
                onClose={() => setShowViewer(false)}
              />
            </div>
          ) : null}
          {hasCopy ? (
            <>
              <p className="mt-1 text-xs">
                Revision {str(copy.revision)} · last updated{" "}
                {new Date(str(copy.updatedAt)).toLocaleString()} · share originals read-only via
                admin-only signed URLs; no GPS shown.
              </p>
              <label className="mt-3 block text-xs font-medium">
                Production document (designer edits are audit-logged)
                <textarea
                  aria-label="Production document JSON"
                  className="mt-1 min-h-[280px] w-full rounded-md border border-line p-2 font-mono text-xs"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                />
              </label>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    let parsed: Dict;
                    try {
                      parsed = JSON.parse(draft) as Dict;
                    } catch {
                      setError("Production document must be valid JSON.");
                      return;
                    }
                    void mutate("Production copy saved as a new revision.", async () =>
                      adminOrderRequest(`/v1/admin/orders/${orderId}/production-copy`, {
                        method: "PUT",
                        body: JSON.stringify({
                          document: parsed,
                          revision: Number(copy.revision),
                          note: "Edited in production copy",
                        }),
                      }),
                    );
                  }}
                >
                  Save revision
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled
                  title="Generate print PDF (coming in Phase 7)"
                >
                  Generate print PDF (coming in Phase 7)
                </Button>
              </div>
              <div className="mt-4 rounded-lg border border-line p-3">
                <h3 className="font-semibold">Reset to customer's version</h3>
                <p className="text-xs">
                  The current working copy is archived read-only and a fresh production copy is
                  created from the customer snapshot.
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <input
                    aria-label="Reset reason"
                    placeholder="Reset reason"
                    className="min-h-11 flex-1 rounded-md border border-line px-2 text-sm"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={busy || reason.trim().length < 2}
                    onClick={() => {
                      if (
                        window.confirm(
                          "Reset the production copy? The old copy is archived read-only.",
                        )
                      )
                        void mutate("Production copy reset and old copy archived.", async () =>
                          adminOrderRequest(`/v1/admin/orders/${orderId}/production-copy/reset`, {
                            method: "POST",
                            body: JSON.stringify({ reason }),
                          }),
                        );
                    }}
                  >
                    Reset to customer's version
                  </Button>
                </div>
              </div>
              {Array.isArray(copy.revisions) && (copy.revisions as Dict[]).length ? (
                <ol className="mt-3 space-y-1 text-xs">
                  {(copy.revisions as Dict[]).map((r) => (
                    <li key={str(r.revision)}>
                      Revision {str(r.revision)} · {new Date(str(r.createdAt)).toLocaleString()} ·{" "}
                      {str(r.note) || "No note"}
                    </li>
                  ))}
                </ol>
              ) : null}
            </>
          ) : (
            <>
              <p className="mt-2 text-sm">
                No production copy exists yet. Create a separate working copy with its own
                revisions; the customer&apos;s project and snapshot stay untouched.
              </p>
              <Button
                type="button"
                size="sm"
                className="mt-3"
                disabled={busy}
                onClick={() =>
                  void mutate(
                    "Production copy created from the customer's final version.",
                    async () =>
                      adminOrderRequest(`/v1/admin/orders/${orderId}/production-copy`, {
                        method: "POST",
                        body: "{}",
                      }),
                  )
                }
              >
                Create production copy
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="ml-2 mt-3"
                disabled
                title="Generate print PDF (coming in Phase 7)"
              >
                Generate print PDF (coming in Phase 7)
              </Button>
            </>
          )}
        </Card>
      ) : null}
    </div>
  );
}

function PhotoStrip({ photos }: { photos: Dict[] }) {
  if (!photos.length)
    return <p className="mt-2 text-sm text-ink-600">No photos were referenced by this snapshot.</p>;
  return (
    <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
      {photos.map((p) => (
        <figure key={str(p.id)} className="rounded border border-line p-2">
          {str(p.url) ? (
            <img
              src={str(p.url)}
              alt="Snapshot preview"
              className="aspect-square w-full rounded object-cover"
            />
          ) : (
            <div className="flex aspect-square items-center justify-center rounded bg-surface-muted p-2 text-center text-xs text-ink-600">
              Photo no longer available — removed by retention policy.
            </div>
          )}
          {p.unavailable ? (
            <figcaption className="mt-1 text-xs text-ink-600">
              Unavailable after retention removal.
            </figcaption>
          ) : null}
        </figure>
      ))}
    </div>
  );
}
