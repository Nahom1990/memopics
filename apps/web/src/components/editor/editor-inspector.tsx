"use client";

import { useMemo, useRef, useState, type ReactNode } from "react";

import {
  CROP_ZOOM_MAX,
  clampCrop,
  elementPlacement,
  frameDpi,
  frameImageGeometry,
  resetCrop,
  spreadClipRect,
  type Crop,
  type DocumentElement,
  type PhotoFrameElement,
  type ResizeConstraints,
  type TextElement,
  type TextStyle,
} from "@photobook/document";

import { useCopy } from "@/components/client-copy";

import { FontPicker } from "./editor-font-picker";
import { containsEthiopic, isEthiopicFont, recommendedEthiopicFont } from "./editor-fonts";
import { CopyIcon, LockIcon, TrashIcon, UnlockIcon } from "./editor-icons";
import { useEditorStore } from "./editor-store";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex items-center justify-between gap-3 text-[11px] font-medium text-ink-600">
      <span className="shrink-0">{label}</span>
      {children}
    </label>
  );
}

function ResizeBehaviour({ element, disabled }: { element: DocumentElement; disabled?: boolean }) {
  const setResizeConstraints = useEditorStore((state) => state.setElementResizeConstraints);
  const constraints = element.resizeConstraints;
  const effective: Required<
    Pick<ResizeConstraints, "preserveAspectRatio" | "allowScale" | "allowRelayout" | "anchor">
  > = {
    preserveAspectRatio: constraints?.preserveAspectRatio ?? element.type !== "photo-frame",
    allowScale: constraints?.allowScale ?? true,
    allowRelayout: constraints?.allowRelayout ?? true,
    anchor: constraints?.anchor ?? "center",
  };
  const preset = !effective.allowScale
    ? "keep-size"
    : effective.preserveAspectRatio
      ? "keep-aspect"
      : effective.allowRelayout
        ? "scale"
        : "custom";
  const update = (patch: Partial<ResizeConstraints>) => {
    setResizeConstraints([element.id], { ...effective, ...patch });
  };

  return (
    <section className="mt-3 space-y-2 border-t border-line pt-2.5" aria-label="Resize behaviour">
      <h3 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-500">
        Resize behaviour
      </h3>
      <label className="block text-[11px] font-medium text-ink-600">
        Behaviour when the book size changes
        <select
          aria-label="Resize behaviour preset"
          value={preset}
          disabled={disabled}
          onChange={(event) => {
            const value = event.target.value;
            if (value === "scale") {
              update({
                allowScale: true,
                allowRelayout: true,
                preserveAspectRatio: false,
                anchor: "center",
              });
            } else if (value === "keep-size") {
              update({
                allowScale: false,
                allowRelayout: false,
                preserveAspectRatio: false,
              });
            } else if (value === "keep-aspect") {
              update({
                allowScale: true,
                allowRelayout: true,
                preserveAspectRatio: true,
              });
            }
          }}
          className="mt-1 min-h-8 w-full rounded-md border border-line bg-surface-raised px-2 text-xs"
        >
          <option value="scale">Scale with layout</option>
          <option value="keep-size">Keep size</option>
          <option value="keep-aspect">Keep aspect ratio</option>
          {preset === "custom" ? <option value="custom">Custom</option> : null}
        </select>
      </label>
      <label className="flex items-center justify-between gap-2 text-[11px] text-ink-700">
        <span>Scale with layout</span>
        <input
          type="checkbox"
          checked={effective.allowScale}
          disabled={disabled}
          onChange={(event) => update({ allowScale: event.target.checked })}
          className="h-4 w-4 accent-brand-700"
        />
      </label>
      <label className="flex items-center justify-between gap-2 text-[11px] text-ink-700">
        <span>Keep aspect ratio</span>
        <input
          type="checkbox"
          checked={effective.preserveAspectRatio}
          disabled={disabled}
          onChange={(event) => update({ preserveAspectRatio: event.target.checked })}
          className="h-4 w-4 accent-brand-700"
        />
      </label>
      <label className="flex items-center justify-between gap-2 text-[11px] text-ink-700">
        <span>Allow relayout</span>
        <input
          type="checkbox"
          checked={effective.allowRelayout}
          disabled={disabled}
          onChange={(event) => update({ allowRelayout: event.target.checked })}
          className="h-4 w-4 accent-brand-700"
        />
      </label>
      <label className="flex items-center justify-between gap-2 text-[11px] text-ink-700">
        <span>Anchor</span>
        <select
          aria-label="Resize anchor"
          value={effective.anchor}
          disabled={disabled}
          onChange={(event) =>
            update({ anchor: event.target.value as ResizeConstraints["anchor"] })
          }
          className="h-8 rounded-md border border-line bg-surface-raised px-1.5 text-xs"
        >
          <option value="start">Start (left / top)</option>
          <option value="center">Centre</option>
          <option value="end">End (right / bottom)</option>
        </select>
      </label>
      <dl className="space-y-1 rounded-md bg-surface-muted/70 p-2 text-[10px] leading-relaxed text-ink-600">
        <div>
          <dt className="inline font-semibold text-ink-800">Scale with layout: </dt>
          <dd className="inline">Resize proportionally with the page and re-fit into its slot.</dd>
        </div>
        <div>
          <dt className="inline font-semibold text-ink-800">Keep size: </dt>
          <dd className="inline">
            Stay at the same millimetres when the page size changes (useful for logos and small
            captions).
          </dd>
        </div>
        <div>
          <dt className="inline font-semibold text-ink-800">Keep aspect ratio: </dt>
          <dd className="inline">
            Protect the shape from stretching; photos and frames keep their proportions.
          </dd>
        </div>
        <div>
          <dt className="inline font-semibold text-ink-800">Anchor: </dt>
          <dd className="inline">
            Start pins to the left/top edge, Centre keeps the middle, End pins to the right/bottom
            edge.
          </dd>
        </div>
      </dl>
    </section>
  );
}

function TextInspector({ element }: { element: TextElement }) {
  const t = useCopy("editor");
  const updateText = useEditorStore((state) => state.updateText);
  const applyTextPreset = useEditorStore((state) => state.applyTextPreset);
  const setTextReadingDirection = useEditorStore((state) => state.setTextReadingDirection);
  const editing = useEditorStore((state) => state.editingTextId === element.id);
  const style = element.style;
  const direction =
    Math.abs(element.rotation - 90) < 0.5
      ? "top-to-bottom"
      : Math.abs(element.rotation + 90) < 0.5
        ? "bottom-to-top"
        : "horizontal";
  const needsEthiopicFont = containsEthiopic(element.content) && !isEthiopicFont(style.fontFamily);

  function patchStyle(patch: Partial<TextStyle>) {
    updateText(element.id, { style: patch });
  }

  function chooseFont(fontFamily: string) {
    patchStyle({
      fontFamily,
      fontFallbackFamily: isEthiopicFont(fontFamily) ? null : recommendedEthiopicFont,
    });
  }

  return (
    <div className="space-y-2.5">
      <textarea
        value={element.content}
        onChange={(event) => updateText(element.id, { content: event.target.value })}
        rows={3}
        disabled={editing}
        className="w-full rounded-md border border-line bg-surface-raised px-2 py-1.5 text-xs text-ink-900 disabled:opacity-70"
        aria-label={t("textContent")}
        aria-describedby={editing ? `${element.id}-editing-hint` : undefined}
      />
      {editing ? (
        <p id={`${element.id}-editing-hint`} className="text-[10px] text-ink-500">
          {t("editingOnCanvasHint")}
        </p>
      ) : null}
      {needsEthiopicFont ? (
        <div className="border-amber-200 bg-amber-50 text-amber-950 rounded-md border p-2 text-[11px]">
          <p>{t("ethiopicFontSuggestion")}</p>
          <button
            type="button"
            className="bg-amber-900 mt-1 rounded-md px-2 py-1 text-[10px] font-semibold text-white"
            onClick={() => chooseFont(recommendedEthiopicFont)}
          >
            {t("useEthiopicFont")}
          </button>
        </div>
      ) : null}
      <Field label={t("textPreset")}>
        <select
          value={style.textStyle}
          onChange={(event) =>
            applyTextPreset(element.id, event.target.value as TextStyle["textStyle"])
          }
          className="min-h-8 w-32 rounded-md border border-line bg-surface-raised px-1.5 text-xs"
        >
          <option value="title">{t("textTitle")}</option>
          <option value="subtitle">{t("textSubtitle")}</option>
          <option value="body">{t("textBody")}</option>
          <option value="caption">{t("textCaption")}</option>
        </select>
      </Field>
      <div className="space-y-1">
        <span className="block text-[11px] font-medium text-ink-600">{t("font")}</span>
        <FontPicker value={style.fontFamily} onChange={chooseFont} />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label={t("size")}>
          <input
            type="number"
            min={4}
            max={240}
            value={style.fontSizePt}
            onChange={(event) => patchStyle({ fontSizePt: Number(event.target.value) })}
            className="h-8 w-16 rounded-md border border-line bg-surface-raised px-1.5 text-xs"
          />
        </Field>
        <Field label={t("weight")}>
          <select
            value={style.weight}
            onChange={(event) => patchStyle({ weight: Number(event.target.value) })}
            className="h-8 w-20 rounded-md border border-line bg-surface-raised px-1.5 text-xs"
          >
            {[300, 400, 500, 600, 700, 800, 900].map((weight) => (
              <option key={weight} value={weight}>
                {weight}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="flex items-center justify-between gap-2">
        <Field label={t("colour")}>
          <input
            type="color"
            value={style.color}
            onChange={(event) => patchStyle({ color: event.target.value })}
            className="h-8 w-12 rounded border border-line bg-surface-raised p-0.5"
          />
        </Field>
        <label className="inline-flex items-center gap-1.5 text-[11px] text-ink-600">
          <input
            type="checkbox"
            checked={style.italic}
            onChange={(event) => patchStyle({ italic: event.target.checked })}
            className="h-3.5 w-3.5 accent-brand-700"
          />
          {t("italic")}
        </label>
      </div>
      <div className="flex gap-1">
        {(["left", "center", "right", "justify"] as const).map((align) => (
          <button
            key={align}
            type="button"
            className={`flex-1 rounded-md border px-1 py-1 text-[10px] font-medium ${
              style.align === align
                ? "border-brand-700 bg-brand-50 text-brand-800"
                : "border-line text-ink-600"
            }`}
            onClick={() => patchStyle({ align })}
          >
            {t(`align_${align}`)}
          </button>
        ))}
      </div>
      <div className="space-y-1">
        <span className="block text-[11px] font-medium text-ink-600">
          {t("textReadingDirection")}
        </span>
        <div className="flex gap-1">
          {(
            [
              ["horizontal", t("textDirectionHorizontal")],
              ["top-to-bottom", t("textDirectionTopToBottom")],
              ["bottom-to-top", t("textDirectionBottomToTop")],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={direction === value}
              className={`flex-1 rounded-md border px-1 py-1 text-[10px] font-medium ${
                direction === value
                  ? "border-brand-700 bg-brand-50 text-brand-800"
                  : "border-line text-ink-600"
              }`}
              onClick={() => setTextReadingDirection(element.id, value)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <Field label={t("lineHeight")}>
        <input
          type="range"
          min={0.8}
          max={2.4}
          step={0.05}
          value={style.lineHeight}
          onChange={(event) => patchStyle({ lineHeight: Number(event.target.value) })}
          className="w-28 accent-brand-700"
        />
      </Field>
      <Field label={t("letterSpacing")}>
        <input
          type="range"
          min={-2}
          max={12}
          step={0.2}
          value={style.letterSpacingPt}
          onChange={(event) => patchStyle({ letterSpacingPt: Number(event.target.value) })}
          className="w-28 accent-brand-700"
        />
      </Field>
      <Field label={t("verticalAlign")}>
        <select
          value={style.verticalAlign}
          onChange={(event) =>
            patchStyle({ verticalAlign: event.target.value as TextStyle["verticalAlign"] })
          }
          className="min-h-8 w-24 rounded-md border border-line bg-surface-raised px-1.5 text-xs"
        >
          <option value="top">{t("alignTop")}</option>
          <option value="middle">{t("alignMiddle")}</option>
          <option value="bottom">{t("alignBottom")}</option>
        </select>
      </Field>
      <div className="flex flex-wrap gap-3 text-[11px] text-ink-600">
        <label className="inline-flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={style.shadow}
            onChange={(event) => patchStyle({ shadow: event.target.checked })}
            className="h-3.5 w-3.5 accent-brand-700"
          />
          {t("shadow")}
        </label>
        <label className="inline-flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={style.autoFit}
            onChange={(event) => patchStyle({ autoFit: event.target.checked })}
            className="h-3.5 w-3.5 accent-brand-700"
          />
          {t("autoGrowHeight")}
        </label>
      </div>
    </div>
  );
}

function dpiTone(badge: "green" | "amber" | "red"): string {
  return badge === "green"
    ? "bg-emerald-50 text-emerald-800 border-emerald-200"
    : badge === "amber"
      ? "bg-amber-50 text-amber-900 border-amber-200"
      : "bg-red-50 text-red-800 border-red-200";
}

function CropRange({
  label,
  value,
  min,
  max,
  step,
  disabled,
  hint,
  hintId,
  onChange,
  onBegin,
  onEnd,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  disabled?: boolean;
  hint?: string;
  hintId?: string;
  onChange: (value: number) => void;
  onBegin: () => void;
  onEnd: () => void;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-ink-600">
        <label htmlFor={hintId ? `${hintId}-input` : undefined}>{label}</label>
        <output className="font-mono text-[11px] tabular-nums text-ink-800">
          {Math.round(value * 100)}%
        </output>
      </div>
      <input
        id={hintId ? `${hintId}-input` : undefined}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-valuetext={
          hint ? `${Math.round(value * 100)}%. ${hint}` : `${Math.round(value * 100)}%`
        }
        aria-describedby={disabled && hintId ? hintId : undefined}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          onBegin();
        }}
        onPointerUp={onEnd}
        onPointerCancel={onEnd}
        onKeyUp={onEnd}
        onChange={(event) => onChange(Number(event.target.value))}
        className="h-11 w-full touch-none accent-brand-700 disabled:opacity-45"
      />
      {disabled && hint ? (
        <p id={hintId} className="text-[10px] leading-relaxed text-ink-500">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

function PhotoInspector({ element }: { element: PhotoFrameElement }) {
  const t = useCopy("editor");
  const updatePhoto = useEditorStore((state) => state.updatePhoto);
  const showFullPhoto = useEditorStore((state) => state.showFullPhoto);
  const setPanel = useEditorStore((state) => state.setPanel);
  const asset = useEditorStore((state) =>
    element.photoId ? (state.document?.assets[element.photoId] ?? null) : null,
  );
  const setCropDraft = useEditorStore((state) => state.setCropDraft);
  const cropDraft = useEditorStore((state) => state.cropDraft);
  const cropping = cropDraft?.elementId === element.id ? cropDraft.crop : null;
  const liveCrop = cropping ?? element.crop;
  const geometry =
    asset?.widthPx && asset.heightPx
      ? frameImageGeometry({
          imageWidthPx: asset.widthPx,
          imageHeightPx: asset.heightPx,
          frameWidth: element.w,
          frameHeight: element.h,
          crop: liveCrop,
        })
      : null;
  const dragRef = useRef<{ start: Crop; current: Crop } | null>(null);

  function beginCropDrag() {
    dragRef.current = { start: element.crop, current: element.crop };
    setCropDraft({ elementId: element.id, crop: element.crop });
  }

  function changeCrop(patch: Partial<Crop>) {
    const base = dragRef.current?.current ?? element.crop;
    const next = clampCrop({ ...base, ...patch });
    if (dragRef.current) {
      dragRef.current.current = next;
      setCropDraft({ elementId: element.id, crop: next });
      return;
    }
    updatePhoto(element.id, { crop: patch });
  }

  function endCropDrag() {
    const drag = dragRef.current;
    dragRef.current = null;
    setCropDraft(null);
    if (!drag) return;
    const changed =
      drag.start.panX !== drag.current.panX ||
      drag.start.panY !== drag.current.panY ||
      drag.start.zoom !== drag.current.zoom ||
      drag.start.w !== drag.current.w ||
      drag.start.h !== drag.current.h ||
      drag.start.straighten !== drag.current.straighten ||
      drag.start.flipX !== drag.current.flipX ||
      drag.start.flipY !== drag.current.flipY;
    if (changed) updatePhoto(element.id, { crop: drag.current });
  }

  const dpi =
    asset?.widthPx && asset.heightPx
      ? frameDpi({
          widthPx: asset.widthPx,
          heightPx: asset.heightPx,
          frameWidthMm: element.w,
          frameHeightMm: element.h,
          crop: element.crop,
        })
      : null;
  const dpiDescription =
    dpi?.badge === "green" ? t("dpiGood") : dpi?.badge === "amber" ? t("dpiCaution") : t("dpiLow");
  return (
    <div className="space-y-2.5" data-photo-element-id={element.id}>
      {dpi ? (
        <div className={`rounded-lg border px-2 py-1.5 text-[11px] ${dpiTone(dpi.badge)}`}>
          <p className="font-semibold">
            {dpi.dpi} DPI · {t(`dpi_${dpi.badge}`)}
          </p>
          <p className="mt-0.5 leading-relaxed">{dpiDescription}</p>
        </div>
      ) : null}
      <button
        type="button"
        className="w-full rounded-md border border-line px-2 py-1.5 text-[11px] font-medium text-ink-700 hover:bg-surface-muted"
        onClick={() => setPanel("images")}
      >
        {t("replacePhoto")}
      </button>
      <CropRange
        label={t("panX")}
        value={liveCrop.panX}
        min={0}
        max={1}
        step={0.01}
        disabled={!geometry || geometry.travelX <= 0.05}
        hint={t("panLocked")}
        hintId={`pan-x-hint-${element.id}`}
        onBegin={beginCropDrag}
        onChange={(value) => changeCrop({ panX: value })}
        onEnd={endCropDrag}
      />
      <CropRange
        label={t("panY")}
        value={liveCrop.panY}
        min={0}
        max={1}
        step={0.01}
        disabled={!geometry || geometry.travelY <= 0.05}
        hint={t("panLocked")}
        hintId={`pan-y-hint-${element.id}`}
        onBegin={beginCropDrag}
        onChange={(value) => changeCrop({ panY: value })}
        onEnd={endCropDrag}
      />
      <CropRange
        label={t("zoom")}
        value={liveCrop.zoom}
        min={1}
        max={CROP_ZOOM_MAX}
        step={0.05}
        hintId={`zoom-hint-${element.id}`}
        onBegin={beginCropDrag}
        onChange={(value) => changeCrop({ zoom: value })}
        onEnd={endCropDrag}
      />
      <div className="grid grid-cols-2 gap-2">
        <Field label={t("border")}>
          <input
            type="number"
            min={0}
            max={20}
            step={0.5}
            value={element.border.widthMm}
            onChange={(event) =>
              updatePhoto(element.id, { border: { widthMm: Number(event.target.value) } })
            }
            className="h-8 w-16 rounded-md border border-line bg-surface-raised px-1.5 text-xs"
          />
        </Field>
        <Field label={t("colour")}>
          <input
            type="color"
            value={element.border.color}
            onChange={(event) => updatePhoto(element.id, { border: { color: event.target.value } })}
            className="h-8 w-12 rounded border border-line bg-surface-raised p-0.5"
          />
        </Field>
      </div>
      <label className="inline-flex items-center gap-1.5 text-[11px] text-ink-600">
        <input
          type="checkbox"
          checked={element.shadow}
          onChange={(event) => updatePhoto(element.id, { shadow: event.target.checked })}
          className="h-3.5 w-3.5 accent-brand-700"
        />
        {t("shadow")}
      </label>
      <div className="flex gap-2">
        <button
          type="button"
          className="flex-1 rounded-md border border-line px-2 py-1.5 text-[11px] font-medium text-ink-700 hover:bg-surface-muted"
          onClick={() => updatePhoto(element.id, { crop: resetCrop() })}
        >
          {t("resetCrop")}
        </button>
        <button
          type="button"
          className="rounded-md border border-line px-2 py-1.5 text-[11px] font-medium text-ink-700 hover:bg-surface-muted"
          onClick={() => updatePhoto(element.id, { photoId: null })}
        >
          {t("removePhoto")}
        </button>
      </div>
      <button
        type="button"
        className="w-full rounded-md border border-brand-300 bg-brand-50 px-2 py-1.5 text-[11px] font-semibold text-brand-800 hover:bg-brand-100"
        onClick={() => showFullPhoto(element.id)}
      >
        {t("showFullPhoto")}
      </button>
    </div>
  );
}

function AccentBinding({ element }: { element: { id: string; accentSlot?: number | null } }) {
  const t = useCopy("editor");
  const document = useEditorStore((state) => state.document);
  const bindAccent = useEditorStore((state) => state.bindAccent);
  if (!document) return null;
  return (
    <Field label={t("themeAccent")}>
      <select
        value={element.accentSlot ?? ""}
        onChange={(event) =>
          bindAccent(
            [element.id],
            event.target.value === "" ? null : (Number(event.target.value) as 0 | 1 | 2),
          )
        }
        className="min-h-8 w-32 rounded-md border border-line bg-surface-raised px-1.5 text-xs"
      >
        <option value="">{t("accentNone")}</option>
        {document.theme.accentColors.map((color, index) => (
          <option key={color} value={index}>
            {t("accentNumber", { number: index + 1 })} · {color}
          </option>
        ))}
      </select>
    </Field>
  );
}

function QrUrlInput({ element }: { element: { id: string; url: string } }) {
  const t = useCopy("editor");
  const updateQr = useEditorStore((state) => state.updateQr);
  const [value, setValue] = useState(element.url);
  return (
    <input
      type="url"
      value={value}
      onChange={(event) => setValue(event.target.value)}
      onBlur={() => {
        if (/^https?:\/\/\S+$/i.test(value.trim())) updateQr(element.id, { url: value.trim() });
        else setValue(element.url);
      }}
      className="w-full rounded-md border border-line bg-surface-raised px-2 py-1.5 text-xs text-ink-900"
      aria-label={t("qrUrl")}
    />
  );
}

export function EditorInspector({
  inline = false,
  templateMode = false,
}: {
  inline?: boolean;
  templateMode?: boolean;
} = {}) {
  const t = useCopy("editor");
  const document = useEditorStore((state) => state.document);
  const selectedIds = useEditorStore((state) => state.selectedIds);
  const clearSelection = useEditorStore((state) => state.clearSelection);
  const removeSelected = useEditorStore((state) => state.removeSelected);
  const duplicateSelected = useEditorStore((state) => state.duplicateSelected);
  const toggleLockSelected = useEditorStore((state) => state.toggleLockSelected);
  const setOpacity = useEditorStore((state) => state.setOpacity);
  const updateShape = useEditorStore((state) => state.updateShape);
  const updateSticker = useEditorStore((state) => state.updateSticker);
  const updateQr = useEditorStore((state) => state.updateQr);

  const element = useMemo(() => {
    if (!document || selectedIds.length !== 1) return null;
    const id = selectedIds[0];
    return [document.cover, ...document.spreads]
      .flatMap((spread) => spread.elements)
      .find((entry) => entry.id === id);
  }, [document, selectedIds]);

  if (!element) return null;
  const spread = document
    ? ([document.cover, ...document.spreads].find((entry) =>
        entry.elements.some((candidate) => candidate.id === element.id),
      ) ?? null)
    : null;
  const placement =
    document && spread
      ? elementPlacement(element, spreadClipRect(document, spread, "preview"))
      : null;
  const typeLabel =
    element.type === "photo-frame"
      ? t("photo")
      : element.type === "text"
        ? t("text")
        : element.type === "shape"
          ? t("shape")
          : element.type === "sticker"
            ? t("sticker")
            : t("qrCode");

  return (
    <aside
      data-editor-inspector
      className={
        inline
          ? "w-full rounded-xl border border-line bg-surface-raised p-3"
          : "absolute right-3 top-3 z-20 max-h-[calc(100%-6rem)] w-64 overflow-y-auto rounded-xl border border-line bg-surface-raised/95 p-3 shadow-lift backdrop-blur"
      }
      aria-label={t("selectionTools")}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-500">
          {typeLabel}
        </h2>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-600 hover:bg-surface-muted"
            onClick={duplicateSelected}
            aria-label={t("duplicate")}
          >
            <CopyIcon className="h-4 w-4" />
          </button>
          <button
            type="button"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-600 hover:bg-surface-muted"
            onClick={toggleLockSelected}
            aria-label={element.locked ? t("unlock") : t("lock")}
          >
            {element.locked ? <UnlockIcon className="h-4 w-4" /> : <LockIcon className="h-4 w-4" />}
          </button>
          <button
            type="button"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-600 hover:bg-surface-muted"
            onClick={removeSelected}
            aria-label={t("delete")}
          >
            <TrashIcon className="h-4 w-4" />
          </button>
          <button
            type="button"
            className="ml-1 rounded px-1.5 py-0.5 text-xs text-ink-500 hover:bg-surface-muted"
            onClick={clearSelection}
            aria-label={t("closeInspector")}
          >
            ×
          </button>
        </div>
      </div>

      {placement?.placement === "partly-outside" ? (
        <p className="border-amber-300 bg-amber-50 text-amber-950 mb-2 rounded-md border px-2 py-1.5 text-[10px] font-medium">
          {t("partlyOutsidePage", { percent: Math.round(placement.visibleFraction * 100) })}
        </p>
      ) : placement?.placement === "completely-outside" ? (
        <p className="mb-2 rounded-md border border-red-300 bg-red-50 px-2 py-1.5 text-[10px] font-medium text-red-950">
          {t("completelyOutsidePage")}
        </p>
      ) : null}

      {element.type === "text" || element.type === "shape" || element.type === "sticker" ? (
        <AccentBinding element={element} />
      ) : null}
      {element.type === "text" ? <TextInspector element={element} /> : null}
      {element.type === "photo-frame" ? <PhotoInspector element={element} /> : null}
      {element.type === "shape" ? (
        <div className="space-y-2.5">
          <Field label={t("fill")}>
            <input
              type="color"
              value={element.fill}
              onChange={(event) => updateShape(element.id, { fill: event.target.value })}
              className="h-8 w-12 rounded border border-line bg-surface-raised p-0.5"
            />
          </Field>
          <Field label={t("stroke")}>
            <input
              type="color"
              value={element.stroke}
              onChange={(event) => updateShape(element.id, { stroke: event.target.value })}
              className="h-8 w-12 rounded border border-line bg-surface-raised p-0.5"
            />
          </Field>
          <Field label={t("strokeWidth")}>
            <input
              type="number"
              min={0}
              max={20}
              step={0.5}
              value={element.strokeWidthMm}
              onChange={(event) =>
                updateShape(element.id, { strokeWidthMm: Number(event.target.value) })
              }
              className="h-8 w-16 rounded-md border border-line bg-surface-raised px-1.5 text-xs"
            />
          </Field>
          {element.shape === "rectangle" ? (
            <Field label={t("cornerRadius")}>
              <input
                type="number"
                min={0}
                max={80}
                step={1}
                value={element.radiusMm}
                onChange={(event) =>
                  updateShape(element.id, { radiusMm: Number(event.target.value) })
                }
                className="h-8 w-16 rounded-md border border-line bg-surface-raised px-1.5 text-xs"
              />
            </Field>
          ) : null}
        </div>
      ) : null}
      {element.type === "sticker" ? (
        <div className="space-y-2.5">
          <Field label={t("stickerTint")}>
            <input
              type="color"
              value={element.tint ?? "#be185d"}
              onChange={(event) => updateSticker(element.id, { tint: event.target.value })}
              className="h-8 w-12 rounded border border-line bg-surface-raised p-0.5"
            />
          </Field>
          <button
            type="button"
            className="text-[11px] font-medium text-brand-700 underline-offset-2 hover:underline"
            onClick={() => updateSticker(element.id, { tint: null })}
          >
            {t("resetTint")}
          </button>
        </div>
      ) : null}
      {element.type === "qr-code" ? (
        <div className="space-y-2.5">
          <QrUrlInput key={`${element.id}:${element.url}`} element={element} />
          <Field label={t("foreground")}>
            <input
              type="color"
              value={element.foreground}
              onChange={(event) => updateQr(element.id, { foreground: event.target.value })}
              className="h-8 w-12 rounded border border-line bg-surface-raised p-0.5"
            />
          </Field>
          <Field label={t("background")}>
            <input
              type="color"
              value={element.background}
              onChange={(event) => updateQr(element.id, { background: event.target.value })}
              className="h-8 w-12 rounded border border-line bg-surface-raised p-0.5"
            />
          </Field>
        </div>
      ) : null}

      {templateMode ? <ResizeBehaviour element={element} /> : null}

      <div className="mt-3 border-t border-line pt-2.5">
        <Field label={t("opacity")}>
          <input
            type="range"
            min={0.1}
            max={1}
            step={0.05}
            value={element.opacity}
            onChange={(event) => setOpacity([element.id], Number(event.target.value))}
            className="w-28 accent-brand-700"
          />
        </Field>
        <p className="mt-1 text-[10px] text-ink-500">{t("lockedHint")}</p>
      </div>
    </aside>
  );
}
