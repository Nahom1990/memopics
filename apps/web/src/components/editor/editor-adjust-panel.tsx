"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import {
  adjustmentPresets,
  adjustmentsEqual,
  applyCropAspect,
  autoEnhance,
  clampAdjustments,
  cropAspectPresets,
  flipCrop,
  neutralAdjustments,
  presetAdjustments,
  resetCrop,
  setCropStraighten,
  setCropZoom,
  type Crop,
  type CropAspectPreset,
  type PhotoAdjustments,
  type PhotoFrameElement,
} from "@photobook/document";

import { useCopy } from "@/components/client-copy";
import { recordEvent, type ProjectDetail } from "@/lib/project-client";

import { useEditorRuntime } from "./editor-runtime";
import { useEditorStore } from "./editor-store";
import { useImage } from "./use-image";

const SLIDERS: Array<{
  key: Exclude<keyof PhotoAdjustments, "presetId" | "blackAndWhite">;
  keyName: string;
  min: number;
  max: number;
}> = [
  { key: "brightness", keyName: "brightness", min: -1, max: 1 },
  { key: "contrast", keyName: "contrast", min: -1, max: 1 },
  { key: "saturation", keyName: "saturation", min: -1, max: 1 },
  { key: "warmth", keyName: "warmth", min: -1, max: 1 },
  { key: "tint", keyName: "tint", min: -1, max: 1 },
  { key: "highlights", keyName: "highlights", min: -1, max: 1 },
  { key: "shadows", keyName: "shadows", min: -1, max: 1 },
  { key: "sharpness", keyName: "sharpness", min: 0, max: 1 },
  { key: "vignette", keyName: "vignette", min: 0, max: 1 },
];

function sampleImage(image: HTMLImageElement): Uint8ClampedArray | null {
  try {
    const edge = 64;
    const scale = Math.min(1, edge / Math.max(image.naturalWidth, image.naturalHeight));
    const width = Math.max(1, Math.round(image.naturalWidth * scale));
    const height = Math.max(1, Math.round(image.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return null;
    context.drawImage(image, 0, 0, width, height);
    return context.getImageData(0, 0, width, height).data;
  } catch {
    return null;
  }
}

function Slider({
  label,
  value,
  min,
  max,
  onPreview,
  onCommit,
  onStart,
  onEnd,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onPreview: (value: number) => void;
  onCommit: (value: number) => void;
  onStart: () => void;
  onEnd: () => void;
}) {
  const [draft, setDraft] = useState(value);
  const interacting = useRef(false);

  useEffect(() => {
    if (!interacting.current) setDraft(value);
  }, [value]);

  const begin = () => {
    interacting.current = true;
    onStart();
  };
  const finish = (next: number) => {
    interacting.current = false;
    setDraft(next);
    onCommit(next);
    onEnd();
  };

  return (
    <div className="block space-y-1.5">
      <span className="flex items-center justify-between text-[11px] font-medium text-ink-700">
        <span>{label}</span>
        <span className="tabular-nums text-ink-500">{Math.round(draft * 100)}</span>
      </span>
      <input
        aria-label={label}
        type="range"
        min={min}
        max={max}
        step={0.01}
        value={draft}
        onPointerDown={begin}
        onKeyDown={() => {
          if (!interacting.current) begin();
        }}
        onChange={(event) => {
          const next = Number(event.currentTarget.value);
          setDraft(next);
          onPreview(next);
        }}
        onPointerUp={(event) => finish(Number(event.currentTarget.value))}
        onKeyUp={(event) => {
          if (
            [
              "ArrowLeft",
              "ArrowRight",
              "ArrowUp",
              "ArrowDown",
              "Home",
              "End",
              "PageUp",
              "PageDown",
            ].includes(event.key)
          ) {
            finish(Number(event.currentTarget.value));
          }
        }}
        onBlur={(event) => {
          if (interacting.current) finish(Number(event.currentTarget.value));
        }}
        className="bg-sand-200 accent-terracotta-600 h-1.5 w-full cursor-pointer appearance-none rounded-full"
      />
    </div>
  );
}

export function EditorAdjustPanel({ project }: { project: ProjectDetail }) {
  const t = useCopy("editor");
  const runtime = useEditorRuntime();
  const production = runtime.mode === "production";
  const document = useEditorStore((state) => state.document);
  const view = useEditorStore((state) => state.view);
  const selectedIds = useEditorStore((state) => state.selectedIds);
  const applyAdjustments = useEditorStore((state) => state.applyAdjustments);
  const execute = useEditorStore((state) => state.execute);
  const setAdjustmentPreview = useEditorStore((state) => state.setAdjustmentPreview);
  const setCropDraft = useEditorStore((state) => state.setCropDraft);
  const setPreviewLowQuality = useEditorStore((state) => state.setPreviewLowQuality);
  const adjustmentPreview = useEditorStore((state) => state.adjustmentPreview);
  const [autoBusy, setAutoBusy] = useState(false);

  const frame = useMemo<PhotoFrameElement | null>(() => {
    if (!document) return null;
    const spread = view.kind === "cover" ? document.cover : document.spreads[view.index];
    if (!spread) return null;
    const selected = spread.elements.find(
      (element): element is PhotoFrameElement =>
        element.type === "photo-frame" && selectedIds.includes(element.id),
    );
    if (selected) return selected;
    return (
      (spread.elements
        .filter((element): element is PhotoFrameElement => element.type === "photo-frame")
        .at(-1) as PhotoFrameElement | undefined) ?? null
    );
  }, [document, view, selectedIds]);

  const photo = frame?.photoId
    ? project.photos.find((entry) => entry.id === frame.photoId)
    : undefined;
  const asset = frame?.photoId ? document?.assets[frame.photoId] : undefined;
  const faceSafe = Boolean(asset?.faceBoxes && asset.faceBoxes.length > 0);
  const url = photo?.previewUrl ?? photo?.thumbUrl ?? null;
  const cors = useImage(url, { crossOrigin: true });
  const plain = useImage(url);
  const image = cors.image ?? plain.image;
  const [aspect, setAspect] = useState<CropAspectPreset>("original");

  if (!frame) {
    return (
      <div className="space-y-3 p-4 text-sm text-ink-600">
        <h3 className="font-display text-lg text-ink-900">{t("adjustTitle")}</h3>
        <p>{t("adjustSelectPhoto")}</p>
      </div>
    );
  }

  const adjustments = frame.adjustments;
  const livePreview =
    adjustmentPreview && adjustmentPreview.elementIds.includes(frame.id)
      ? adjustmentPreview.adjustments
      : null;
  const preview = (next: Partial<PhotoAdjustments>) => {
    setAdjustmentPreview({
      elementIds: [frame.id],
      adjustments: next,
    });
  };
  const analyze = (scope: "photo" | "page" | "all", presetId: string) => {
    if (!production) recordEvent(project.id, "adjustment_used", { presetId, scope });
  };
  const commit = (next: Partial<PhotoAdjustments>, presetId?: string) => {
    setAdjustmentPreview(null);
    setPreviewLowQuality(false);
    execute({ type: "set-adjustments", elementIds: [frame.id], adjustments: next });
    analyze("photo", presetId ?? "custom");
  };
  const start = () => setPreviewLowQuality(true);

  const imageWidth = image?.naturalWidth || photo?.width || 1;
  const imageHeight = image?.naturalHeight || photo?.height || 1;

  const commitCrop = (next: Partial<Crop>) => {
    execute({ type: "set-crop", elementIds: [frame.id], crop: next });
  };

  const setAspectPreset = (preset: CropAspectPreset) => {
    setAspect(preset);
    const next = applyCropAspect(frame.crop, preset, imageWidth, imageHeight);
    commitCrop(next);
  };

  const applyAuto = () => {
    setAutoBusy(true);
    try {
      const data = image ? sampleImage(image) : null;
      const next = data
        ? autoEnhance(data)
        : clampAdjustments({ brightness: 0.06, contrast: 0.04, saturation: 0.05, warmth: 0.02 });
      commit(next, "auto");
    } finally {
      setAutoBusy(false);
    }
  };

  return (
    <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
      <header className="space-y-1">
        <h3 className="font-display text-lg text-ink-900">{t("adjustTitle")}</h3>
        <p className="text-xs leading-relaxed text-ink-600">{t("adjustBody")}</p>
      </header>

      <div className="grid gap-2">
        <button
          type="button"
          onClick={applyAuto}
          disabled={autoBusy}
          className="rounded-full bg-ink-950 px-3 py-2 text-xs font-semibold text-cream disabled:opacity-60"
        >
          {t("autoEnhance")}
        </button>
        <button
          type="button"
          onClick={() => commit(neutralAdjustments, "reset")}
          className="border-sand-300 rounded-full border px-3 py-2 text-xs font-semibold text-ink-800"
        >
          {t("resetAdjustments")}
        </button>
      </div>

      <section className="space-y-2">
        <h4 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-500">
          {t("presets")}
        </h4>
        <div className="grid grid-cols-2 gap-1.5">
          {adjustmentPresets.map((preset) => {
            const active = adjustmentsEqual(adjustments, presetAdjustments(preset.id));
            return (
              <button
                key={preset.id}
                type="button"
                title={preset.description}
                aria-pressed={active}
                onClick={() => commit(presetAdjustments(preset.id), preset.id)}
                className={`rounded-lg border px-2 py-1.5 text-left text-[11px] font-medium transition ${
                  active
                    ? "border-terracotta-500 bg-terracotta-50 text-terracotta-800"
                    : "border-sand-200 hover:border-sand-300 bg-white/70 text-ink-700"
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      </section>

      <section className="space-y-3">
        <h4 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-500">
          {t("fineTune")}
        </h4>
        {SLIDERS.map((slider) => (
          <Slider
            key={slider.key}
            label={t(slider.keyName)}
            value={Number(livePreview?.[slider.key] ?? adjustments[slider.key])}
            min={slider.min}
            max={slider.max}
            onStart={start}
            onPreview={(value) => preview({ [slider.key]: value })}
            onCommit={(value) => commit({ [slider.key]: value })}
            onEnd={() => setPreviewLowQuality(false)}
          />
        ))}
        <button
          type="button"
          aria-pressed={adjustments.blackAndWhite}
          onClick={() => commit({ blackAndWhite: !adjustments.blackAndWhite })}
          className={`w-full rounded-lg border px-3 py-2 text-xs font-semibold ${
            adjustments.blackAndWhite
              ? "border-ink-950 bg-ink-950 text-cream"
              : "border-sand-300 text-ink-800"
          }`}
        >
          {t("blackAndWhite")}
        </button>
      </section>

      <section className="space-y-2">
        <h4 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-500">
          {t("applyTo")}
        </h4>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => {
              applyAdjustments("page", adjustments);
              analyze("page", "custom");
            }}
            className="border-sand-200 rounded-lg border px-2 py-1.5 text-[11px] font-medium text-ink-700"
          >
            {t("applyToPage")}
          </button>
          <button
            type="button"
            onClick={() => {
              applyAdjustments("all", adjustments);
              analyze("all", "custom");
            }}
            className="border-sand-200 rounded-lg border px-2 py-1.5 text-[11px] font-medium text-ink-700"
          >
            {t("applyToBook")}
          </button>
        </div>
      </section>

      <section className="border-sand-200 space-y-3 border-t pt-4">
        <h4 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-500">
          {t("cropTitle")}
        </h4>
        <div className="flex flex-wrap gap-1.5">
          {cropAspectPresets.map((preset) => (
            <button
              key={preset.id}
              type="button"
              aria-pressed={aspect === preset.id}
              onClick={() => setAspectPreset(preset.id)}
              className={`rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                aspect === preset.id
                  ? "border-terracotta-500 bg-terracotta-50 text-terracotta-800"
                  : "border-sand-200 text-ink-700"
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>
        <Slider
          label={`${t("straighten")} (°)`}
          value={frame.crop.straighten ?? 0}
          min={-15}
          max={15}
          onStart={start}
          onPreview={(value) =>
            setCropDraft({ elementId: frame.id, crop: setCropStraighten(frame.crop, value) })
          }
          onCommit={(value) => {
            setCropDraft(null);
            setPreviewLowQuality(false);
            commitCrop(setCropStraighten(frame.crop, value));
          }}
          onEnd={() => setPreviewLowQuality(false)}
        />
        <Slider
          label={t("zoom")}
          value={frame.crop.zoom}
          min={1}
          max={8}
          onStart={start}
          onPreview={(value) =>
            setCropDraft({ elementId: frame.id, crop: setCropZoom(frame.crop, value) })
          }
          onCommit={(value) => {
            setCropDraft(null);
            setPreviewLowQuality(false);
            commitCrop(setCropZoom(frame.crop, value));
          }}
          onEnd={() => setPreviewLowQuality(false)}
        />
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => commitCrop(flipCrop(frame.crop, "x"))}
            className="border-sand-200 rounded-lg border px-2 py-1.5 text-[11px] font-medium text-ink-700"
          >
            {t("flipHorizontal")}
          </button>
          <button
            type="button"
            onClick={() => commitCrop(flipCrop(frame.crop, "y"))}
            className="border-sand-200 rounded-lg border px-2 py-1.5 text-[11px] font-medium text-ink-700"
          >
            {t("flipVertical")}
          </button>
        </div>
        <button
          type="button"
          onClick={() => {
            setAspect("original");
            commitCrop(resetCrop());
          }}
          className="border-sand-300 w-full rounded-lg border px-3 py-2 text-xs font-semibold text-ink-800"
        >
          {t("resetCrop")}
        </button>
        {faceSafe ? (
          <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1.5 text-[11px] leading-relaxed text-emerald-900">
            {t("faceSafeHint")}
          </p>
        ) : null}
        <p className="text-[11px] text-ink-500">{t("cropKeyboardHint")}</p>
      </section>
    </div>
  );
}
