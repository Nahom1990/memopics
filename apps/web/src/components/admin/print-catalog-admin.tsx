"use client";

import { Button, Card } from "@photobook/ui";
import { useState } from "react";

import { publicEnv } from "@/env.public";

import { AdminNotice, AdminPageHeader } from "./admin-ui";

type SizeItem = Record<string, unknown> & {
  id: string;
  key: string;
  label: string;
  displayName: string;
  trimWidthMm: number;
  trimHeightMm: number;
  orientation: string;
  aspectClass: string;
  sortOrder: number;
  marketingLabel: string;
  enabled: boolean;
  bleedMm: number;
  safeMm: number;
  gutterMm: number;
  coverTurnInMm: number;
  boardOverhangMm: number;
  priceFactor: number;
  allowedBindings: string[];
  bindingLimits: Record<string, { minPages: number; maxPages: number; pageStep: number }>;
  gutterSafeMm: Record<string, number>;
  spineWidthMmByBinding: Record<string, number>;
};

type EquipmentItem = Record<string, unknown> & {
  id: string;
  key: string;
  name: string;
  kind: string;
  status: string;
  maxWidthMm: number | null;
  maxHeightMm: number | null;
  minWidthMm: number | null;
  minHeightMm: number | null;
  marginMm: number;
  borderless: boolean;
  rotationAllowed: boolean;
  duplex: boolean;
  paperMinGsm: number | null;
  paperMaxGsm: number | null;
  notes: string;
  costFactor: number;
  sortOrder: number;
};

type Combo = {
  sizeKey: string;
  bindingKey: string;
  coverKey: string;
  sizeLabel: string;
  bindingLabel: string;
  coverLabel: string;
  status: string;
  printable: boolean;
  enabled: boolean;
  newlyPossible: boolean;
  interior: {
    status: string;
    unit: { label: string; widthMm: number; heightMm: number };
    finishing: Array<{ name: string; checked: boolean; fits: boolean; limitLabel: string }>;
  };
  cover: {
    status: string;
    unit: { label: string; widthMm: number; heightMm: number };
    finishing: Array<{ name: string; checked: boolean; fits: boolean; limitLabel: string }>;
  };
};

export type PrintCatalogSnapshot = {
  sizes: SizeItem[];
  equipment: EquipmentItem[];
  combinations: Combo[];
  newlyPossible: Combo[];
};

const apiBase = () => publicEnv.NEXT_PUBLIC_API_URL.replace(/\/$/, "");

async function mutate<T>(path: string, method: string, body?: unknown): Promise<T> {
  const response = await fetch(`${apiBase()}${path}`, {
    method,
    credentials: "include",
    headers: body === undefined ? {} : { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const payload = (await response.json().catch(() => null)) as
    { detail?: string; title?: string } | T | null;
  if (!response.ok) {
    const error = payload as { detail?: string; title?: string } | null;
    throw new Error(error?.detail ?? error?.title ?? `Request failed (${response.status}).`);
  }
  return payload as T;
}

function numberOrNull(value: string): number | null {
  if (value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

const BOX = "min-h-10 rounded-md border border-line bg-white px-2.5 text-sm text-ink-950";
const LABEL = "grid gap-1 text-xs font-semibold text-ink-700";

export function PrintSizesAdmin({ initial }: { initial: PrintCatalogSnapshot }) {
  const [snapshot, setSnapshot] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  async function run(action: () => Promise<PrintCatalogSnapshot>, success: string) {
    setError(null);
    setMessage(null);
    try {
      setSnapshot(await action());
      setMessage(success);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong.");
    }
  }

  function move(index: number, direction: -1 | 1) {
    const size = snapshot.sizes[index];
    const neighbour = snapshot.sizes[index + direction];
    if (!size || !neighbour) return;
    void run(async () => {
      await mutate(`/v1/admin/print/sizes/${size.id}`, "PATCH", { sortOrder: neighbour.sortOrder });
      const result = await mutate<PrintCatalogSnapshot>(
        `/v1/admin/print/sizes/${neighbour.id}`,
        "PATCH",
        { sortOrder: size.sortOrder },
      );
      return result;
    }, `Reordered ${size.label}.`);
  }

  function saveSize(id: string, form: HTMLFormElement) {
    const data = new FormData(form);
    const bindings = ["layflat", "hardcover", "wireo"].filter(
      (binding) => data.get(`binding-${binding}`) === "on",
    );
    const bindingLimits = Object.fromEntries(
      bindings.map((binding) => [
        binding,
        {
          minPages: Number(data.get(`min-${binding}`) || 4),
          maxPages: Number(data.get(`max-${binding}`) || 400),
          pageStep: Number(data.get(`step-${binding}`) || 1),
        },
      ]),
    );
    const gutterSafeMm = Object.fromEntries(
      bindings.map((binding) => [binding, Number(data.get(`gutter-${binding}`) || 10)]),
    );
    const spineWidthMmByBinding = Object.fromEntries(
      bindings.map((binding) => [binding, Number(data.get(`spine-${binding}`) || 10)]),
    );
    void run(
      () =>
        mutate<PrintCatalogSnapshot>(`/v1/admin/print/sizes/${id}`, "PATCH", {
          label: String(data.get("label") ?? ""),
          displayName: String(data.get("displayName") ?? ""),
          trimWidthMm: Number(data.get("trimWidthMm")),
          trimHeightMm: Number(data.get("trimHeightMm")),
          orientation: String(data.get("orientation")),
          aspectClass: String(data.get("aspectClass")),
          sortOrder: Number(data.get("sortOrder")),
          marketingLabel: String(data.get("marketingLabel") ?? ""),
          enabled: data.get("enabled") === "on",
          bleedMm: Number(data.get("bleedMm")),
          safeMm: Number(data.get("safeMm")),
          gutterMm: Number(data.get("gutterMm")),
          coverTurnInMm: Number(data.get("coverTurnInMm")),
          boardOverhangMm: Number(data.get("boardOverhangMm")),
          priceFactor: Number(data.get("priceFactor")),
          allowedBindings: bindings,
          bindingLimits,
          gutterSafeMm,
          spineWidthMmByBinding,
        }),
      "Size saved. Existing projects keep their size snapshot.",
    );
  }

  function addSize(form: HTMLFormElement) {
    const data = new FormData(form);
    void run(
      () =>
        mutate<PrintCatalogSnapshot>("/v1/admin/print/sizes", "POST", {
          key: String(data.get("key") ?? ""),
          label: String(data.get("label") ?? ""),
          trimWidthMm: Number(data.get("trimWidthMm")),
          trimHeightMm: Number(data.get("trimHeightMm")),
          orientation: String(data.get("orientation")),
          enabled: data.get("enabled") === "on",
        }),
      "Size added. Its combinations start disabled until you review the matrix.",
    ).then(() => setAdding(false));
  }

  function toggleCombo(combo: Combo, enabled: boolean) {
    void run(
      () =>
        mutate<PrintCatalogSnapshot>("/v1/admin/print/combinations", "PATCH", {
          sizeKey: combo.sizeKey,
          bindingKey: combo.bindingKey,
          coverKey: combo.coverKey,
          enabled,
        }),
      `${combo.sizeLabel} · ${combo.bindingLabel} · ${combo.coverLabel} ${
        enabled ? "enabled" : "disabled"
      }.`,
    );
  }

  return (
    <div className="space-y-7">
      <AdminPageHeader
        eyebrow="Admin → Print settings → Sizes"
        title="Size catalog and printability matrix"
        description="Catalog rows drive the configurator, pricing placeholders, editor geometry, pre-flight and the matrix. Projects snapshot their chosen size so edits here never change existing books."
      />
      {error ? <AdminNotice tone="error">{error}</AdminNotice> : null}
      {message ? <AdminNotice tone="success">{message}</AdminNotice> : null}

      <section
        aria-labelledby="newly-possible-heading"
        className="border-amber-300 bg-amber-50 rounded-xl border p-4"
      >
        <h2 id="newly-possible-heading" className="font-serif text-xl font-semibold text-ink-950">
          Newly possible, not yet enabled ({snapshot.newlyPossible.length})
        </h2>
        <p className="mt-1 text-sm text-ink-700">
          These combinations fit equipment in service but are never enabled automatically. Review
          and switch them on in the matrix below.
        </p>
        {snapshot.newlyPossible.length === 0 ? (
          <p className="mt-2 text-sm text-ink-600">Nothing waiting for approval.</p>
        ) : (
          <ul className="mt-3 flex flex-wrap gap-2">
            {snapshot.newlyPossible.map((combo) => (
              <li key={`${combo.sizeKey}|${combo.bindingKey}|${combo.coverKey}`}>
                <button
                  type="button"
                  onClick={() => toggleCombo(combo, true)}
                  className="border-amber-500 hover:bg-amber-100 min-h-10 rounded-full border bg-white px-3 text-sm font-medium text-ink-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
                >
                  Enable {combo.sizeLabel} · {combo.bindingLabel} · {combo.coverLabel}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="sizes-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="sizes-heading" className="font-serif text-2xl font-semibold text-ink-950">
            Sizes ({snapshot.sizes.length})
          </h2>
          <Button type="button" variant="secondary" onClick={() => setAdding((value) => !value)}>
            {adding ? "Close add size" : "Add a size"}
          </Button>
        </div>
        {adding ? (
          <Card className="p-5">
            <form
              className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
              onSubmit={(event) => {
                event.preventDefault();
                addSize(event.currentTarget);
              }}
            >
              <label className={LABEL}>
                Key (immutable)
                <input
                  className={BOX}
                  name="key"
                  required
                  pattern="[a-z0-9][a-z0-9-]*"
                  placeholder="30x30"
                />
              </label>
              <label className={LABEL}>
                Display name
                <input className={BOX} name="label" required placeholder="30 × 30 cm" />
              </label>
              <label className={LABEL}>
                Width mm
                <input
                  className={BOX}
                  name="trimWidthMm"
                  type="number"
                  min={10}
                  step={0.1}
                  required
                />
              </label>
              <label className={LABEL}>
                Height mm
                <input
                  className={BOX}
                  name="trimHeightMm"
                  type="number"
                  min={10}
                  step={0.1}
                  required
                />
              </label>
              <label className={LABEL}>
                Orientation
                <select className={BOX} name="orientation" defaultValue="square">
                  <option value="square">Square</option>
                  <option value="portrait">Portrait</option>
                  <option value="landscape">Landscape</option>
                </select>
              </label>
              <label className="flex min-h-11 items-center gap-2 self-end text-sm font-medium text-ink-800">
                <input type="checkbox" name="enabled" /> Enabled in catalog
              </label>
              <div className="sm:col-span-2 lg:col-span-4">
                <Button type="submit">Add size</Button>
              </div>
            </form>
          </Card>
        ) : null}
        <div className="space-y-3">
          {snapshot.sizes.map((size, index) => (
            <details key={size.id} className="rounded-xl border border-line bg-surface-raised p-4">
              <summary className="cursor-pointer list-none text-sm font-semibold text-ink-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600">
                <span className="inline-flex flex-wrap items-center gap-2">
                  <span>{size.label}</span>
                  <span className="rounded-full bg-paper px-2 py-0.5 text-xs font-medium text-ink-600">
                    {size.trimWidthMm} × {size.trimHeightMm} mm
                  </span>
                  <span className="rounded-full bg-paper px-2 py-0.5 text-xs font-medium text-ink-600">
                    {size.orientation} · {size.aspectClass}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                      size.enabled ? "bg-green-100 text-green-900" : "bg-stone-200 text-stone-700"
                    }`}
                  >
                    {size.enabled ? "Enabled" : "Disabled"}
                  </span>
                  <span className="text-xs font-normal text-ink-500">key: {size.key}</span>
                </span>
              </summary>
              <form
                className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  saveSize(size.id, event.currentTarget);
                }}
              >
                <label className={LABEL}>
                  Label
                  <input className={BOX} name="label" defaultValue={size.label} required />
                </label>
                <label className={LABEL}>
                  Display name
                  <input
                    className={BOX}
                    name="displayName"
                    defaultValue={size.displayName}
                    required
                  />
                </label>
                <label className={LABEL}>
                  Marketing label
                  <input className={BOX} name="marketingLabel" defaultValue={size.marketingLabel} />
                </label>
                <label className={LABEL}>
                  Sort order
                  <input
                    className={BOX}
                    name="sortOrder"
                    type="number"
                    defaultValue={size.sortOrder}
                  />
                </label>
                <label className={LABEL}>
                  Width mm
                  <input
                    className={BOX}
                    name="trimWidthMm"
                    type="number"
                    step={0.1}
                    min={10}
                    defaultValue={size.trimWidthMm}
                    required
                  />
                </label>
                <label className={LABEL}>
                  Height mm
                  <input
                    className={BOX}
                    name="trimHeightMm"
                    type="number"
                    step={0.1}
                    min={10}
                    defaultValue={size.trimHeightMm}
                    required
                  />
                </label>
                <label className={LABEL}>
                  Orientation
                  <select className={BOX} name="orientation" defaultValue={size.orientation}>
                    <option value="square">Square</option>
                    <option value="portrait">Portrait</option>
                    <option value="landscape">Landscape</option>
                  </select>
                </label>
                <label className={LABEL}>
                  Aspect class
                  <select className={BOX} name="aspectClass" defaultValue={size.aspectClass}>
                    <option value="square">Square</option>
                    <option value="portrait-tall">Portrait tall</option>
                    <option value="portrait-standard">Portrait standard</option>
                    <option value="landscape-standard">Landscape standard</option>
                    <option value="landscape-wide">Landscape wide</option>
                  </select>
                </label>
                <label className={LABEL}>
                  Bleed (mm)
                  <input
                    className={BOX}
                    name="bleedMm"
                    type="number"
                    step={0.1}
                    min={0}
                    max={20}
                    defaultValue={size.bleedMm}
                  />
                </label>
                <label className={LABEL}>
                  Safe margin (mm)
                  <input
                    className={BOX}
                    name="safeMm"
                    type="number"
                    step={0.1}
                    min={0}
                    max={40}
                    defaultValue={size.safeMm}
                  />
                </label>
                <label className={LABEL}>
                  Default gutter (mm)
                  <input
                    className={BOX}
                    name="gutterMm"
                    type="number"
                    step={0.1}
                    min={0}
                    max={40}
                    defaultValue={size.gutterMm}
                  />
                </label>
                <label className={LABEL}>
                  Cover turn-in (mm)
                  <input
                    className={BOX}
                    name="coverTurnInMm"
                    type="number"
                    step={0.1}
                    min={0}
                    max={40}
                    defaultValue={size.coverTurnInMm}
                  />
                </label>
                <label className={LABEL}>
                  Board overhang (mm)
                  <input
                    className={BOX}
                    name="boardOverhangMm"
                    type="number"
                    step={0.1}
                    min={0}
                    max={40}
                    defaultValue={size.boardOverhangMm}
                  />
                </label>
                <label className={LABEL}>
                  Pricing factor
                  <input
                    className={BOX}
                    name="priceFactor"
                    type="number"
                    step={0.01}
                    min={0}
                    max={20}
                    defaultValue={size.priceFactor}
                  />
                </label>
                <label className="flex min-h-10 items-center gap-2 self-end text-sm font-medium text-ink-800">
                  <input type="checkbox" name="enabled" defaultChecked={size.enabled} /> Enabled
                </label>
                <fieldset className="grid gap-3 rounded-lg border border-line p-3 sm:col-span-2 lg:col-span-4 lg:grid-cols-3">
                  <legend className="px-1 text-xs font-semibold text-ink-700">
                    Binding availability and limits
                  </legend>
                  {(["layflat", "hardcover", "wireo"] as const).map((binding) => (
                    <div key={binding} className="space-y-2 rounded-md bg-paper p-3">
                      <label className="flex items-center gap-2 text-sm font-semibold text-ink-900">
                        <input
                          type="checkbox"
                          name={`binding-${binding}`}
                          defaultChecked={size.allowedBindings.includes(binding)}
                        />
                        {binding === "layflat"
                          ? "Lay-flat"
                          : binding === "hardcover"
                            ? "Hardcover"
                            : "Wire-O"}
                      </label>
                      <div className="grid grid-cols-3 gap-2">
                        <label className={LABEL}>
                          Min pages
                          <input
                            className={BOX}
                            name={`min-${binding}`}
                            type="number"
                            defaultValue={size.bindingLimits[binding]?.minPages ?? 20}
                          />
                        </label>
                        <label className={LABEL}>
                          Max pages
                          <input
                            className={BOX}
                            name={`max-${binding}`}
                            type="number"
                            defaultValue={size.bindingLimits[binding]?.maxPages ?? 120}
                          />
                        </label>
                        <label className={LABEL}>
                          Step
                          <input
                            className={BOX}
                            name={`step-${binding}`}
                            type="number"
                            defaultValue={size.bindingLimits[binding]?.pageStep ?? 1}
                          />
                        </label>
                        <label className={LABEL}>
                          Gutter mm
                          <input
                            className={BOX}
                            name={`gutter-${binding}`}
                            type="number"
                            defaultValue={size.gutterSafeMm[binding] ?? size.gutterMm}
                          />
                        </label>
                        <label className={LABEL}>
                          Spine mm
                          <input
                            className={BOX}
                            name={`spine-${binding}`}
                            type="number"
                            disabled={binding === "wireo"}
                            defaultValue={
                              binding === "wireo" ? 0 : (size.spineWidthMmByBinding[binding] ?? 10)
                            }
                          />
                        </label>
                      </div>
                    </div>
                  ))}
                </fieldset>
                <div className="flex flex-wrap items-center gap-2 sm:col-span-2 lg:col-span-4">
                  <Button type="submit">Save {size.label}</Button>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => move(index, -1)}
                    disabled={index === 0}
                  >
                    Move up
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => move(index, 1)}
                    disabled={index === snapshot.sizes.length - 1}
                  >
                    Move down
                  </Button>
                </div>
              </form>
            </details>
          ))}
        </div>
      </section>

      <section aria-labelledby="matrix-heading" className="space-y-3">
        <h2 id="matrix-heading" className="font-serif text-2xl font-semibold text-ink-950">
          Printability matrix
        </h2>
        <p className="text-sm leading-relaxed text-ink-700">
          Computed live from the in-service equipment registry and size rules. Interior and cover
          are independent print units and can use different printers. Empty finishing limits read
          “not checked”.
        </p>
        <div className="overflow-x-auto rounded-xl border border-line bg-surface-raised">
          <table className="w-full min-w-[58rem] border-collapse text-left text-sm">
            <thead className="bg-paper text-xs uppercase tracking-wide text-ink-600">
              <tr>
                <th scope="col" className="p-3">
                  Size
                </th>
                <th scope="col" className="p-3">
                  Binding / cover
                </th>
                <th scope="col" className="p-3">
                  Result
                </th>
                <th scope="col" className="p-3">
                  Interior unit
                </th>
                <th scope="col" className="p-3">
                  Cover wrap unit
                </th>
                <th scope="col" className="p-3">
                  Switched on
                </th>
              </tr>
            </thead>
            <tbody>
              {snapshot.combinations.map((combo) => (
                <tr
                  key={`${combo.sizeKey}|${combo.bindingKey}|${combo.coverKey}`}
                  className="border-t border-line align-top"
                >
                  <th scope="row" className="p-3 font-semibold text-ink-950">
                    {combo.sizeLabel}
                  </th>
                  <td className="p-3 text-ink-700">
                    {combo.bindingLabel}
                    <br />
                    {combo.coverLabel}
                  </td>
                  <td className="p-3">
                    <span
                      className={
                        combo.printable ? "font-medium text-green-800" : "font-medium text-clay"
                      }
                    >
                      {combo.status}
                    </span>
                    {combo.newlyPossible ? (
                      <span className="bg-amber-100 text-amber-900 ml-2 rounded-full px-2 py-0.5 text-xs font-semibold">
                        Newly possible
                      </span>
                    ) : null}
                  </td>
                  <td className="p-3 text-xs leading-relaxed text-ink-700">
                    <strong>
                      {combo.interior.unit.widthMm.toFixed(1)} ×{" "}
                      {combo.interior.unit.heightMm.toFixed(1)} mm
                    </strong>
                    <br />
                    {combo.interior.status}
                    <br />
                    Finishing:{" "}
                    {combo.interior.finishing.length === 0
                      ? "none registered"
                      : combo.interior.finishing
                          .map(
                            (entry) =>
                              `${entry.name}: ${entry.checked ? (entry.fits ? "fits" : "blocked") : "not checked"}`,
                          )
                          .join("; ")}
                  </td>
                  <td className="p-3 text-xs leading-relaxed text-ink-700">
                    <strong>
                      {combo.cover.unit.widthMm.toFixed(1)} × {combo.cover.unit.heightMm.toFixed(1)}{" "}
                      mm
                    </strong>
                    <br />
                    {combo.cover.status}
                    <br />
                    Finishing:{" "}
                    {combo.cover.finishing.length === 0
                      ? "none registered"
                      : combo.cover.finishing
                          .map(
                            (entry) =>
                              `${entry.name}: ${entry.checked ? (entry.fits ? "fits" : "blocked") : "not checked"}`,
                          )
                          .join("; ")}
                  </td>
                  <td className="p-3">
                    <button
                      type="button"
                      aria-pressed={combo.enabled}
                      onClick={() => toggleCombo(combo, !combo.enabled)}
                      className={`min-h-10 rounded-md border px-3 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 ${combo.enabled ? "border-green-700 bg-green-50 text-green-900" : "border-line bg-white text-ink-700"}`}
                    >
                      {combo.enabled ? "Enabled — turn off" : "Disabled — enable"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

const KIND_LABELS: Record<string, string> = {
  "sheet-fed": "Sheet-fed printer",
  "roll-fed": "Roll-fed printer",
  outsourced: "Outsourced print partner",
  guillotine: "Guillotine / cutter",
  laminator: "Laminator",
  "book-press": "Book press",
  "wire-o-binder": "Wire-O binder",
  "case-maker": "Hardcover case-maker",
};

function limitLabel(kind: string): string {
  if (kind === "guillotine") return "Max cut length (mm; empty = not checked)";
  if (kind === "laminator") return "Max width (mm; empty = not checked)";
  if (kind === "wire-o-binder") return "Max bind length (mm; empty = not checked)";
  if (kind === "case-maker") return "Max board width (mm; empty = not checked)";
  return "Max width / short side (mm; empty = unlimited)";
}

export function PrintEquipmentAdmin({ initial }: { initial: PrintCatalogSnapshot }) {
  const [snapshot, setSnapshot] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [preview, setPreview] = useState<{
    name: string;
    newlyPrintable: Array<{
      sizeLabel: string;
      bindingLabel: string;
      coverLabel: string;
      status: string;
    }>;
  } | null>(null);
  const [adding, setAdding] = useState(false);

  async function run(action: () => Promise<PrintCatalogSnapshot>, success: string) {
    setError(null);
    setMessage(null);
    try {
      setSnapshot(await action());
      setMessage(success);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong.");
    }
  }

  async function unlock(id: string, name: string) {
    setError(null);
    try {
      const result = await mutate<{
        newlyPrintable: Array<{
          sizeLabel: string;
          bindingLabel: string;
          coverLabel: string;
          status: string;
        }>;
      }>(`/v1/admin/print/equipment/${id}/unlock-preview`, "GET");
      setPreview({ name, newlyPrintable: result.newlyPrintable });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Preview failed.");
    }
  }

  function payload(form: HTMLFormElement) {
    const data = new FormData(form);
    return {
      name: String(data.get("name") ?? ""),
      kind: String(data.get("kind") ?? "sheet-fed"),
      status: String(data.get("status") ?? "planned"),
      maxWidthMm: numberOrNull(String(data.get("maxWidthMm") ?? "")),
      maxHeightMm: numberOrNull(String(data.get("maxHeightMm") ?? "")),
      minWidthMm: numberOrNull(String(data.get("minWidthMm") ?? "")),
      minHeightMm: numberOrNull(String(data.get("minHeightMm") ?? "")),
      marginMm: Number(data.get("marginMm") || 0),
      borderless: data.get("borderless") === "on",
      rotationAllowed: data.get("rotationAllowed") === "on",
      duplex: data.get("duplex") === "on",
      paperMinGsm: numberOrNull(String(data.get("paperMinGsm") ?? "")),
      paperMaxGsm: numberOrNull(String(data.get("paperMaxGsm") ?? "")),
      notes: String(data.get("notes") ?? ""),
      costFactor: Number(data.get("costFactor") || 1),
      sortOrder: Number(data.get("sortOrder") || 0),
    };
  }

  function save(id: string, form: HTMLFormElement) {
    void run(
      () => mutate<PrintCatalogSnapshot>(`/v1/admin/print/equipment/${id}`, "PATCH", payload(form)),
      "Equipment saved. Matrix and newly-possible list Recalculated.",
    );
  }

  function add(form: HTMLFormElement) {
    void run(
      () => mutate<PrintCatalogSnapshot>("/v1/admin/print/equipment", "POST", payload(form)),
      "Equipment added. Existing projects keep their production snapshot.",
    ).then(() => setAdding(false));
  }

  function retire(item: EquipmentItem) {
    void run(
      () =>
        mutate<PrintCatalogSnapshot>(`/v1/admin/print/equipment/${item.id}`, "PATCH", {
          status: "retired",
        }),
      `${item.name} retired. Existing projects keep their production snapshot.`,
    );
  }

  return (
    <div className="space-y-7">
      <AdminPageHeader
        eyebrow="Admin → Print settings → Equipment"
        title="Printers and finishing registry"
        description="Printability is recomputed immediately on any edit. In-service printers and equipment drive the matrix; retiring or re-limiting never edits existing projects or orders. Empty finishing limits show as “not checked”."
      />
      {error ? <AdminNotice tone="error">{error}</AdminNotice> : null}
      {message ? <AdminNotice tone="success">{message}</AdminNotice> : null}

      <section aria-labelledby="equipment-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="equipment-heading" className="font-serif text-2xl font-semibold text-ink-950">
            Equipment ({snapshot.equipment.length})
          </h2>
          <Button type="button" variant="secondary" onClick={() => setAdding((value) => !value)}>
            {adding ? "Close add equipment" : "Add equipment"}
          </Button>
        </div>
        {adding ? (
          <Card className="p-5">
            <form
              className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
              onSubmit={(event) => {
                event.preventDefault();
                add(event.currentTarget);
              }}
            >
              <label className={LABEL}>
                Name
                <input className={BOX} name="name" required />
              </label>
              <label className={LABEL}>
                Kind
                <select className={BOX} name="kind" defaultValue="sheet-fed">
                  {Object.entries(KIND_LABELS).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className={LABEL}>
                Status
                <select className={BOX} name="status" defaultValue="planned">
                  <option value="planned">Planned</option>
                  <option value="in_service">In service</option>
                  <option value="retired">Retired</option>
                </select>
              </label>
              <label className={LABEL}>
                Sort order
                <input className={BOX} name="sortOrder" type="number" defaultValue={0} />
              </label>
              <label className={LABEL}>
                Max width / short side mm
                <input className={BOX} name="maxWidthMm" type="number" step={0.1} />
              </label>
              <label className={LABEL}>
                Max length / secondary mm
                <input className={BOX} name="maxHeightMm" type="number" step={0.1} />
              </label>
              <label className={LABEL}>
                Min width mm
                <input className={BOX} name="minWidthMm" type="number" step={0.1} />
              </label>
              <label className={LABEL}>
                Min height mm
                <input className={BOX} name="minHeightMm" type="number" step={0.1} />
              </label>
              <label className={LABEL}>
                Non-printable margin mm
                <input className={BOX} name="marginMm" type="number" step={0.1} defaultValue={0} />
              </label>
              <label className={LABEL}>
                Paper min gsm
                <input className={BOX} name="paperMinGsm" type="number" step={1} />
              </label>
              <label className={LABEL}>
                Paper max gsm
                <input className={BOX} name="paperMaxGsm" type="number" step={1} />
              </label>
              <label className={LABEL}>
                Cost factor
                <input
                  className={BOX}
                  name="costFactor"
                  type="number"
                  step={0.01}
                  defaultValue={1}
                />
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="borderless" defaultChecked /> Borderless support
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="rotationAllowed" defaultChecked /> 90° rotation allowed
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="duplex" /> Duplex
              </label>
              <label className={`${LABEL} sm:col-span-2 lg:col-span-4`}>
                Notes
                <textarea className={`${BOX} min-h-20 py-2`} name="notes" />
              </label>
              <div className="sm:col-span-2 lg:col-span-4">
                <Button type="submit">Add equipment</Button>
              </div>
            </form>
          </Card>
        ) : null}
        <div className="space-y-3">
          {snapshot.equipment.map((item) => (
            <details key={item.id} className="rounded-xl border border-line bg-surface-raised p-4">
              <summary className="cursor-pointer list-none text-sm font-semibold text-ink-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600">
                <span className="inline-flex flex-wrap items-center gap-2">
                  <span>{item.name}</span>
                  <span className="rounded-full bg-paper px-2 py-0.5 text-xs font-medium text-ink-600">
                    {KIND_LABELS[item.kind] ?? item.kind}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-semibold ${item.status === "in_service" ? "bg-green-100 text-green-900" : item.status === "retired" ? "bg-stone-200 text-stone-700" : "bg-amber-100 text-amber-900"}`}
                  >
                    {item.status.replace("_", " ")}
                  </span>
                  <span className="text-xs font-normal text-ink-500">key: {item.key}</span>
                </span>
              </summary>
              <form
                className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  save(item.id, event.currentTarget);
                }}
              >
                <label className={LABEL}>
                  Name
                  <input className={BOX} name="name" defaultValue={item.name} required />
                </label>
                <label className={LABEL}>
                  Kind
                  <select className={BOX} name="kind" defaultValue={item.kind}>
                    {Object.entries(KIND_LABELS).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={LABEL}>
                  Status
                  <select className={BOX} name="status" defaultValue={item.status}>
                    <option value="planned">Planned</option>
                    <option value="in_service">In service</option>
                    <option value="retired">Retired</option>
                  </select>
                </label>
                <label className={LABEL}>
                  Sort order
                  <input
                    className={BOX}
                    name="sortOrder"
                    type="number"
                    defaultValue={item.sortOrder}
                  />
                </label>
                <label className={LABEL}>
                  {limitLabel(item.kind)}
                  <input
                    className={BOX}
                    name="maxWidthMm"
                    type="number"
                    step={0.1}
                    defaultValue={item.maxWidthMm ?? ""}
                  />
                </label>
                <label className={LABEL}>
                  {item.kind === "book-press" || item.kind === "case-maker"
                    ? "Max height / depth mm (empty = not checked)"
                    : "Max length (mm; empty = unlimited / not checked)"}
                  <input
                    className={BOX}
                    name="maxHeightMm"
                    type="number"
                    step={0.1}
                    defaultValue={item.maxHeightMm ?? ""}
                  />
                </label>
                <label className={LABEL}>
                  Min width mm
                  <input
                    className={BOX}
                    name="minWidthMm"
                    type="number"
                    step={0.1}
                    defaultValue={item.minWidthMm ?? ""}
                  />
                </label>
                <label className={LABEL}>
                  Min height mm
                  <input
                    className={BOX}
                    name="minHeightMm"
                    type="number"
                    step={0.1}
                    defaultValue={item.minHeightMm ?? ""}
                  />
                </label>
                <label className={LABEL}>
                  Non-printable margin mm
                  <input
                    className={BOX}
                    name="marginMm"
                    type="number"
                    step={0.1}
                    defaultValue={item.marginMm}
                  />
                </label>
                <label className={LABEL}>
                  Paper min gsm
                  <input
                    className={BOX}
                    name="paperMinGsm"
                    type="number"
                    defaultValue={item.paperMinGsm ?? ""}
                  />
                </label>
                <label className={LABEL}>
                  Paper max gsm
                  <input
                    className={BOX}
                    name="paperMaxGsm"
                    type="number"
                    defaultValue={item.paperMaxGsm ?? ""}
                  />
                </label>
                <label className={LABEL}>
                  Cost factor
                  <input
                    className={BOX}
                    name="costFactor"
                    type="number"
                    step={0.01}
                    defaultValue={item.costFactor}
                  />
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="borderless" defaultChecked={item.borderless} />{" "}
                  Borderless support
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    name="rotationAllowed"
                    defaultChecked={item.rotationAllowed}
                  />{" "}
                  90° rotation allowed
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="duplex" defaultChecked={item.duplex} /> Duplex
                </label>
                <label className={`${LABEL} sm:col-span-2 lg:col-span-4`}>
                  Notes
                  <textarea
                    className={`${BOX} min-h-20 py-2`}
                    name="notes"
                    defaultValue={item.notes}
                  />
                </label>
                <div className="flex flex-wrap items-center gap-2 sm:col-span-2 lg:col-span-4">
                  <Button type="submit">Save {item.name}</Button>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => void unlock(item.id, item.name)}
                  >
                    What would this unlock?
                  </Button>
                  {item.status !== "retired" ? (
                    <Button type="button" variant="ghost" onClick={() => retire(item)}>
                      Retire
                    </Button>
                  ) : null}
                </div>
              </form>
            </details>
          ))}
        </div>
      </section>

      {preview ? (
        <section
          aria-live="polite"
          className="rounded-xl border border-brand-300 bg-brand-50/50 p-4"
        >
          <h2 className="font-serif text-xl font-semibold text-ink-950">
            What would {preview.name} unlock?
          </h2>
          {preview.newlyPrintable.length === 0 ? (
            <p className="mt-2 text-sm text-ink-700">
              Nothing new would become printable with current sizes and limits.
            </p>
          ) : (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink-800">
              {preview.newlyPrintable.map((entry) => (
                <li key={`${entry.sizeLabel}|${entry.bindingLabel}|${entry.coverLabel}`}>
                  {entry.sizeLabel} · {entry.bindingLabel} · {entry.coverLabel} — {entry.status}
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      <Card className="max-w-3xl p-5 text-sm leading-relaxed text-ink-700">
        <h2 className="font-serif text-xl font-semibold text-ink-950">Matrix effect</h2>
        <p className="mt-2">
          View the recomputed size × binding × cover matrix, interior/cover unit sizes and switch
          combinations on the{" "}
          <a
            className="font-medium text-brand-800 underline underline-offset-4"
            href="/admin/settings/print/sizes"
          >
            Sizes page
          </a>
          .
        </p>
      </Card>
    </div>
  );
}
