"use client";

import { useLayoutEffect, useRef, useState } from "react";

import type { TextElement, TextStyle } from "@photobook/document";

import { useCopy } from "@/components/client-copy";

import { editorFonts } from "./editor-fonts";
import { useEditorStore } from "./editor-store";

interface TextToolbarProps {
  element: TextElement;
  scale: number;
  contentX: number;
  contentY: number;
  pan: { x: number; y: number };
  container: { width: number; height: number };
  editing: boolean;
}

const alignments: Array<TextStyle["align"]> = ["left", "center", "right", "justify"];

export function TextToolbar({
  element,
  scale,
  contentX,
  contentY,
  pan,
  container,
  editing,
}: TextToolbarProps) {
  const t = useCopy("editor");
  const updateText = useEditorStore((state) => state.updateText);
  const beginTextEditing = useEditorStore((state) => state.beginTextEditing);
  const duplicateSelected = useEditorStore((state) => state.duplicateSelected);
  const removeSelected = useEditorStore((state) => state.removeSelected);
  const reorderSelected = useEditorStore((state) => state.reorderSelected);
  const applyTextStyleToAll = useEditorStore((state) => state.applyTextStyleToAll);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const [toolbarSize, setToolbarSize] = useState({ width: 560, height: 48 });
  const [clipRight, setClipRight] = useState(container.width);
  const [clipBottom, setClipBottom] = useState(container.height);

  useLayoutEffect(() => {
    const node = toolbarRef.current;
    if (!node) return;
    const measure = () => {
      const rect = node.getBoundingClientRect();
      setToolbarSize((current) =>
        Math.abs(current.width - rect.width) < 1 && Math.abs(current.height - rect.height) < 1
          ? current
          : { width: rect.width, height: rect.height },
      );
      const parent = node.parentElement?.getBoundingClientRect();
      if (parent) {
        const inspector = document
          .querySelector<HTMLElement>("[data-editor-inspector]")
          ?.getBoundingClientRect();
        const right =
          inspector && inspector.width > 0 && inspector.left > parent.left
            ? inspector.left - parent.left
            : parent.width;
        setClipRight((current) => (Math.abs(current - right) < 1 ? current : right));
        const viewportBottom = window.visualViewport
          ? window.visualViewport.height + window.visualViewport.offsetTop
          : window.innerHeight;
        const bottom = Math.min(parent.height, viewportBottom - parent.top);
        setClipBottom((current) =>
          Math.abs(current - bottom) < 1 ? current : Math.max(160, bottom),
        );
      }
    };
    measure();
    window.visualViewport?.addEventListener("resize", measure);
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => {
      window.visualViewport?.removeEventListener("resize", measure);
      observer.disconnect();
    };
  }, []);

  const width = element.w * scale;
  const height = element.h * scale;
  const angle = (element.rotation * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  // Konva rotates a Group around its top-left corner, not its centre.
  const corners = (
    [
      [0, 0],
      [width, 0],
      [width, height],
      [0, height],
    ] as const
  ).map(([x, y]): [number, number] => [x * cos - y * sin, x * sin + y * cos]);
  const minX = Math.min(...corners.map(([x]) => x));
  const minY = Math.min(...corners.map(([, y]) => y));
  const maxY = Math.max(...corners.map(([, y]) => y));
  const boxHeight = maxY - minY;
  const boxLeft = pan.x + contentX + element.x * scale + minX;
  const boxTop = pan.y + contentY + element.y * scale + minY;
  const margin = 8;
  const gap = 54;
  const mobile = typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches;
  const visualBottom = clipBottom - (mobile ? 124 : 8);
  const below = boxTop + boxHeight + gap;
  const above = boxTop - toolbarSize.height - gap;
  const placeBelow = below + toolbarSize.height <= visualBottom - margin;
  const top = Math.max(margin, placeBelow ? below : above);
  const left = Math.max(
    margin,
    Math.min(Math.max(margin, clipRight) - toolbarSize.width - margin, boxLeft),
  );

  const stylePatch = (patch: Partial<TextStyle>) => updateText(element.id, { style: patch });
  const colour = element.style.color;

  return (
    <div
      ref={toolbarRef}
      role="toolbar"
      aria-label={t("textToolbar")}
      data-testid="text-toolbar"
      data-placement={placeBelow ? "below" : "above"}
      className="absolute z-40 flex max-w-[calc(100%-16px)] flex-wrap items-center gap-1 rounded-lg border border-line bg-surface/95 px-2 py-1.5 text-[11px] text-ink-800 shadow-lift backdrop-blur"
      style={{ left, top, maxWidth: Math.max(320, clipRight - margin * 2) }}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <button
        type="button"
        className="rounded px-2 py-1 font-semibold text-brand-700 hover:bg-surface-muted"
        aria-pressed={editing}
        onClick={() => beginTextEditing(element.id)}
      >
        {t("editText")}
      </button>
      <label className="sr-only" htmlFor="text-toolbar-font">
        {t("font")}
      </label>
      <select
        id="text-toolbar-font"
        aria-label={t("font")}
        className="h-8 max-w-28 rounded border border-line bg-surface px-1"
        value={element.style.fontFamily}
        onChange={(event) => stylePatch({ fontFamily: event.target.value })}
      >
        {editorFonts.map((font) => (
          <option key={font.id} value={font.id}>
            {font.label}
          </option>
        ))}
      </select>
      <label className="flex items-center gap-1">
        <span className="sr-only">{t("fontSize")}</span>
        <input
          aria-label={t("fontSize")}
          type="number"
          min={4}
          max={240}
          step={1}
          className="h-8 w-16 rounded border border-line bg-surface px-1"
          value={Math.round(element.style.fontSizePt)}
          onChange={(event) => {
            const value = Number(event.target.value);
            if (Number.isFinite(value)) {
              stylePatch({ fontSizePt: Math.max(4, Math.min(240, value)) });
            }
          }}
        />
        <span aria-hidden="true">pt</span>
      </label>
      <label className="relative grid h-8 w-8 place-items-center rounded border border-line bg-surface">
        <span className="sr-only">{t("colour")}</span>
        <span
          className="h-4 w-4 rounded-full border border-ink-300"
          style={{ backgroundColor: colour }}
          aria-hidden="true"
        />
        <input
          aria-label={t("colour")}
          type="color"
          className="absolute inset-0 cursor-pointer opacity-0"
          value={colour}
          onChange={(event) => stylePatch({ color: event.target.value })}
        />
      </label>
      <div role="group" aria-label={t("align")} className="flex items-center">
        {alignments.map((align) => (
          <button
            key={align}
            type="button"
            aria-label={t(`align_${align}`)}
            aria-pressed={element.style.align === align}
            className={`h-8 min-w-8 rounded px-1.5 ${
              element.style.align === align
                ? "bg-brand-700 text-white"
                : "text-ink-700 hover:bg-surface-muted"
            }`}
            onClick={() => stylePatch({ align })}
          >
            {align === "left" ? "L" : align === "center" ? "C" : align === "right" ? "R" : "J"}
          </button>
        ))}
      </div>
      <label className="flex items-center gap-1 whitespace-nowrap">
        <input
          type="checkbox"
          checked={element.style.autoFit}
          onChange={(event) => stylePatch({ autoFit: event.target.checked })}
        />
        {t("autoGrowHeight")}
      </label>
      <span className="mx-0.5 h-5 w-px bg-line" aria-hidden="true" />
      <button
        type="button"
        className="rounded px-1.5 py-1 hover:bg-surface-muted"
        aria-label={t("bringForward")}
        title={t("bringForward")}
        onClick={() => reorderSelected("forward")}
      >
        ↑
      </button>
      <button
        type="button"
        className="rounded px-1.5 py-1 hover:bg-surface-muted"
        aria-label={t("sendBackward")}
        title={t("sendBackward")}
        onClick={() => reorderSelected("backward")}
      >
        ↓
      </button>
      <button
        type="button"
        className="rounded px-1.5 py-1 hover:bg-surface-muted"
        aria-label={t("duplicate")}
        title={t("duplicate")}
        onClick={duplicateSelected}
      >
        ⧉
      </button>
      <button
        type="button"
        className="text-danger-700 hover:bg-danger-50 rounded px-1.5 py-1"
        aria-label={t("delete")}
        title={t("delete")}
        onClick={removeSelected}
      >
        ×
      </button>
      <button
        type="button"
        className="rounded px-1.5 py-1 hover:bg-surface-muted"
        onClick={() => applyTextStyleToAll(element.id)}
      >
        {t("applyToAllText")}
      </button>
    </div>
  );
}
