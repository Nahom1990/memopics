import QRCode from "qrcode";
import { notFound } from "next/navigation";

import { adminApi } from "@/lib/admin-api";
import { requireStaffShell } from "@/lib/admin-session";
import { STAGES } from "@/lib/admin-orders-client";

type Dict = Record<string, unknown>;
const d = (v: unknown): Dict => (v && typeof v === "object" ? (v as Dict) : {});
const s = (v: unknown, f = "") =>
  typeof v === "string" ? v : typeof v === "number" ? String(v) : f;

export default async function OrderSheetPage({ params }: { params: Promise<{ id: string }> }) {
  await requireStaffShell();
  const { id } = await params;
  const result = await adminApi<{ order: Dict }>(`/v1/admin/orders/${id}`);
  if (!result.ok || !result.data?.order) notFound();
  const order = result.data.order;
  const contact = d(order.contact);
  const item = d(order.item);
  const selections = d(order.selections);
  const code = s(order.code);
  const origin = (
    process.env.PUBLIC_WEB_URL ??
    process.env.AUTH_URL ??
    "http://localhost:3000"
  ).replace(/\/$/, "");
  const qr = await QRCode.toDataURL(`${origin}/admin/orders/${id}`);
  return (
    <main className="mx-auto max-w-[210mm] bg-white p-8 text-black print:p-0">
      <div className="flex items-start justify-between gap-6 border-b-2 border-black pb-4">
        <div>
          <p className="text-xs uppercase tracking-[0.2em]">Luma workshop order sheet</p>
          <h1 className="mt-1 font-serif text-5xl font-bold">{code}</h1>
          <p className="mt-2 text-sm">
            Created {new Date(s(order.createdAt)).toLocaleDateString()}
          </p>
        </div>
        <div className="text-center">
          <img src={qr} alt={`QR code linking to admin order ${code}`} width={128} height={128} />
          <p className="text-[10px]">Admin order page</p>
        </div>
      </div>
      <section className="mt-4 grid grid-cols-2 gap-x-8 gap-y-2 text-sm">
        <p>
          <strong>Customer:</strong> {s(contact.fullName)}
        </p>
        <p>
          <strong>Phone:</strong> {s(contact.phone)}
        </p>
        <p>
          <strong>Size:</strong> {s(item.size)}
        </p>
        <p>
          <strong>Binding / variant:</strong> {s(item.binding)} / {s(selections.bindingVariantKey)}
        </p>
        <p>
          <strong>Paper type:</strong> {s(selections.paperKey)}
        </p>
        <p>
          <strong>Cover:</strong> {s(item.cover)} / {s(selections.coverVariantKey)}
        </p>
        <p>
          <strong>Page count:</strong> {s(item.pageCount, "—")}
        </p>
        <p>
          <strong>Copies:</strong> {s(order.copies)}
        </p>
        <p>
          <strong>Extras:</strong>{" "}
          {Array.isArray(selections.extras) && selections.extras.length
            ? (selections.extras as string[]).join(", ")
            : "None"}
          {selections.premiumBoard ? " · Premium board" : ""}
        </p>
        <p>
          <strong>Delivery preference:</strong> {s(contact.deliveryPreference)}
        </p>
        <p className="col-span-2">
          <strong>Customer note:</strong> {s(contact.note) || "—"}
        </p>
      </section>
      <section className="mt-5 border-t border-black pt-4">
        <h2 className="font-semibold">Production stage</h2>
        <div className="mt-2 grid grid-cols-2 gap-3 text-base">
          {STAGES.map((stage) => (
            <label key={stage} className="flex items-center gap-2">
              <span className="inline-block h-5 w-5 border-2 border-black" aria-hidden="true" />
              {stage}
              {s(order.productionStage) === stage ? " (current)" : ""}
            </label>
          ))}
        </div>
      </section>
      <section className="mt-6 border-t border-black pt-4">
        <h2 className="font-semibold">Workshop notes (handwritten)</h2>
        <div className="mt-3 space-y-8">
          {[1, 2, 3, 4, 5, 6].map((line) => (
            <div key={line} className="border-b border-neutral-400" />
          ))}
        </div>
      </section>
    </main>
  );
}
