"use client";

import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";

import type { TextElement } from "@photobook/document";

import { useCopy } from "@/components/client-copy";

import { gripCursor, resizeTextBox, type TextBoxRect, type TextGrip } from "./editor-text-resize";
import { useEditorStore } from "./editor-store";

interface TextTransformOverlayProps {
  element: TextElement;
  scale: number;
  contentX: number;
  contentY: number;
  pan: { x: number; y: number };
  editing: boolean;
  onDraftChange: (elementId: string, rect: TextBoxRect | null) => void;
}

const grips: Array<{ grip: TextGrip; className: string; label: string }> = [
  {
    grip: "top-left",
    className: "left-[-44px] top-[-44px]",
    label: "Resize text from the top left",
  },
  {
    grip: "top",
    className: "left-1/2 top-[-44px] -translate-x-1/2",
    label: "Resize text from the top",
  },
  {
    grip: "top-right",
    className: "right-[-44px] top-[-44px]",
    label: "Resize text from the top right",
  },
  {
    grip: "left",
    className: "left-[-44px] top-1/2 -translate-y-1/2",
    label: "Resize text from the left",
  },
  {
    grip: "right",
    className: "right-[-44px] top-1/2 -translate-y-1/2",
    label: "Resize text from the right",
  },
  {
    grip: "bottom-left",
    className: "bottom-[-44px] left-[-44px]",
    label: "Resize text from the bottom left",
  },
  {
    grip: "bottom",
    className: "bottom-[-44px] left-1/2 -translate-x-1/2",
    label: "Resize text from the bottom",
  },
  {
    grip: "bottom-right",
    className: "right-[-44px] bottom-[-44px]",
    label: "Resize text from the bottom right",
  },
];

function mmRect(element: TextElement): TextBoxRect {
  return {
    x: element.x,
    y: element.y,
    w: element.w,
    h: element.h,
    fontSizePt: element.style.fontSizePt,
  };
}

export function TextTransformOverlay({
  element,
  scale,
  contentX,
  contentY,
  pan,
  editing,
  onDraftChange,
}: TextTransformOverlayProps) {
  const t = useCopy("editor");
  const execute = useEditorStore((state) => state.execute);
  const [draft, setDraft] = useState<TextBoxRect | null>(null);
  const draftRef = useRef<TextBoxRect | null>(null);
  const startRef = useRef<{ x: number; y: number; rect: TextBoxRect } | null>(null);
  const moveRef = useRef<((event: globalThis.PointerEvent) => void) | null>(null);
  const upRef = useRef<((event: globalThis.PointerEvent) => void) | null>(null);

  const rect = draft ?? mmRect(element);
  const left = pan.x + contentX + rect.x * scale;
  const top = pan.y + contentY + rect.y * scale;
  const width = rect.w * scale;
  const height = rect.h * scale;

  function updateDraft(next: TextBoxRect | null) {
    draftRef.current = next;
    setDraft(next);
    onDraftChange(element.id, next);
  }

  function commit(next: TextBoxRect) {
    setDraft(null);
    draftRef.current = null;
    onDraftChange(element.id, null);
    execute({
      type: "set-elements-rect",
      elements: [
        {
          elementId: element.id,
          x: next.x,
          y: next.y,
          w: next.w,
          h: next.h,
          rotation: element.rotation,
          fontSizePt: next.fontSizePt,
        },
      ],
    });
  }

  function startDrag(grip: TextGrip, event: ReactPointerEvent<HTMLButtonElement>) {
    if (editing || element.locked || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const start = { x: event.clientX, y: event.clientY, rect: mmRect(element) };
    startRef.current = start;
    let moved = false;
    const angle = (element.rotation * Math.PI) / 180;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);

    const move = (moveEvent: globalThis.PointerEvent) => {
      if (!startRef.current) return;
      const screenDx = moveEvent.clientX - start.x;
      const screenDy = moveEvent.clientY - start.y;
      if (Math.abs(screenDx) + Math.abs(screenDy) > 1) moved = true;
      const dxMm = (screenDx * cos + screenDy * sin) / scale;
      const dyMm = (-screenDx * sin + screenDy * cos) / scale;
      updateDraft(resizeTextBox(start.rect, grip, dxMm, dyMm));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      moveRef.current = null;
      upRef.current = null;
      startRef.current = null;
      const next = draftRef.current;
      if (next && moved) commit(next);
      else updateDraft(null);
    };
    moveRef.current = move;
    upRef.current = up;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }

  useEffect(() => {
    return () => {
      if (moveRef.current) window.removeEventListener("pointermove", moveRef.current);
      if (upRef.current) {
        window.removeEventListener("pointerup", upRef.current);
        window.removeEventListener("pointercancel", upRef.current);
      }
      onDraftChange(element.id, null);
    };
  }, [element.id, onDraftChange]);

  function onGripKeyDown(grip: TextGrip, event: KeyboardEvent<HTMLButtonElement>) {
    if (editing || element.locked) return;
    const step = event.shiftKey ? 10 : 1;
    let dx = 0;
    let dy = 0;
    if (event.key === "ArrowLeft") dx = -step;
    else if (event.key === "ArrowRight") dx = step;
    else if (event.key === "ArrowUp") dy = -step;
    else if (event.key === "ArrowDown") dy = step;
    else return;
    const horizontal = grip.includes("left") || grip.includes("right");
    const vertical = grip.includes("top") || grip.includes("bottom");
    if ((!horizontal && dx !== 0) || (!vertical && dy !== 0)) return;
    event.preventDefault();
    event.stopPropagation();
    commit(resizeTextBox(mmRect(element), grip, dx, dy));
  }

  return (
    <div
      className="pointer-events-none absolute z-20"
      style={{
        left,
        top,
        width,
        height,
        transform: `rotate(${element.rotation}deg)`,
        transformOrigin: "top left",
      }}
      data-testid="text-transform-overlay"
      data-text-outline="true"
    >
      <div
        className="pointer-events-none absolute inset-0 rounded-[1px] border-2 border-white"
        style={{
          boxShadow: "0 0 0 1px #171311, inset 0 0 0 1px #171311",
        }}
        aria-hidden="true"
      />
      {!editing && !element.locked
        ? grips.map(({ grip, className, label }) => {
            const prominent = grip === "left" || grip === "right";
            return (
              <button
                key={grip}
                type="button"
                aria-label={t(
                  grip === "left"
                    ? "resizeTextLeft"
                    : grip === "right"
                      ? "resizeTextRight"
                      : grip === "top"
                        ? "resizeTextTop"
                        : grip === "bottom"
                          ? "resizeTextBottom"
                          : grip === "top-left"
                            ? "resizeTextTopLeft"
                            : grip === "top-right"
                              ? "resizeTextTopRight"
                              : grip === "bottom-left"
                                ? "resizeTextBottomLeft"
                                : "resizeTextBottomRight",
                )}
                title={label}
                data-testid={`text-grip-${grip}`}
                className={`pointer-events-auto absolute grid h-11 w-11 touch-none place-items-center rounded-full ${
                  prominent ? "z-20" : "z-10"
                } ${className}`}
                style={{ cursor: gripCursor(grip) }}
                onPointerDown={(event) => startDrag(grip, event)}
                onKeyDown={(event) => onGripKeyDown(grip, event)}
              >
                <span
                  className={
                    prominent
                      ? "block h-5 w-2.5 rounded-full bg-white shadow-[0_0_0_1px_#171311]"
                      : "block h-3 w-3 rounded-full bg-white shadow-[0_0_0_1px_#171311]"
                  }
                  aria-hidden="true"
                />
              </button>
            );
          })
        : null}
      {draft ? (
        <output
          aria-live="polite"
          className="pointer-events-none absolute -top-8 left-1/2 -translate-x-1/2 whitespace-nowrap rounded bg-ink-950/90 px-2 py-1 text-[11px] font-medium text-white shadow"
        >
          {draft.w.toFixed(0)} × {draft.h.toFixed(0)} mm · {draft.fontSizePt.toFixed(0)} pt
        </output>
      ) : null}
    </div>
  );
}
