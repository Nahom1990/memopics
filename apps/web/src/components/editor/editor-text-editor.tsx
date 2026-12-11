"use client";

import { pointsToMm, type TextElement } from "@photobook/document";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
} from "react";

import { fontCssStack } from "./editor-fonts";

function textOffsetForPoint(
  node: HTMLTextAreaElement,
  clientX: number,
  clientY: number,
): number | null {
  if (typeof document === "undefined") return null;
  const rect = node.getBoundingClientRect();
  const style = window.getComputedStyle(node);
  const mirror = document.createElement("div");
  Object.assign(mirror.style, {
    position: "fixed",
    left: `${rect.left}px`,
    top: `${rect.top}px`,
    width: `${rect.width}px`,
    margin: "0",
    padding: style.padding,
    border: "0",
    fontFamily: style.fontFamily,
    fontSize: style.fontSize,
    fontWeight: style.fontWeight,
    fontStyle: style.fontStyle,
    lineHeight: style.lineHeight,
    letterSpacing: style.letterSpacing,
    textAlign: style.textAlign,
    whiteSpace: "pre-wrap",
    overflowWrap: "break-word",
    opacity: "0",
    pointerEvents: "none",
    zIndex: "-1",
  } satisfies Partial<CSSStyleDeclaration>);
  mirror.textContent = node.value;
  document.body.appendChild(mirror);
  try {
    const range = document.caretRangeFromPoint?.(clientX, clientY);
    if (!range || !mirror.contains(range.startContainer)) return null;
    const before = document.createRange();
    before.selectNodeContents(mirror);
    before.setEnd(range.startContainer, range.startOffset);
    return Math.min(node.value.length, before.toString().length);
  } catch {
    return null;
  } finally {
    mirror.remove();
  }
}

export function EditorTextEditor({
  element,
  scale,
  contentX,
  contentY,
  pan,
  color,
  caret,
  onCommit,
  onFinish,
}: {
  element: TextElement;
  scale: number;
  contentX: number;
  contentY: number;
  pan: { x: number; y: number };
  color: string;
  caret: { clientX: number; clientY: number } | null;
  onCommit: (content: string, heightMm: number) => void;
  onFinish: () => void;
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const outerRef = useRef<HTMLDivElement>(null);
  const doneRef = useRef(false);
  const [content, setContent] = useState(element.content);
  const [boxHeight, setBoxHeight] = useState(Math.max(24, element.h * scale));
  const [shiftY, setShiftY] = useState(0);
  const autoFit = element.style.autoFit;
  const fontSize = pointsToMm(element.style.fontSizePt) * scale;
  const width = element.w * scale;
  const height = autoFit ? Math.max(element.h * scale, boxHeight) : element.h * scale;
  const left = pan.x + contentX + element.x * scale;
  const top = pan.y + contentY + element.y * scale;

  function finish(commit = true) {
    if (doneRef.current) return;
    doneRef.current = true;
    if (commit) {
      onCommit(content, autoFit ? Math.max(8, height / scale) : element.h);
    }
    onFinish();
  }

  useLayoutEffect(() => {
    const node = textareaRef.current;
    if (!node || !autoFit) return;
    const next = Math.max(24, node.scrollHeight + 2);
    if (Math.abs(next - boxHeight) > 1) setBoxHeight(next);
  }, [autoFit, boxHeight, content, element.style.fontSizePt, scale]);

  useEffect(() => {
    const node = textareaRef.current;
    if (!node) return;
    const frame = requestAnimationFrame(() => {
      node.focus({ preventScroll: true });
      const offset = caret ? textOffsetForPoint(node, caret.clientX, caret.clientY) : null;
      const position = offset ?? node.value.length;
      node.setSelectionRange(position, position);
    });
    return () => cancelAnimationFrame(frame);
  }, [caret]);

  useEffect(() => {
    function onPointerDown(event: PointerEvent) {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (outerRef.current?.contains(target)) return;
      if (target.closest("[data-editor-inspector]")) return;
      finish();
    }
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  });

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    function update() {
      if (!viewport) return;
      const visibleBottom = viewport.height + viewport.offsetTop;
      setShiftY(Math.max(0, top + height - visibleBottom + 12));
    }
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    update();
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
    };
  }, [height, top]);

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      finish();
    }
  }

  function onPaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    event.preventDefault();
    const node = event.currentTarget;
    let text = event.clipboardData.getData("text/plain");
    if (!text) {
      const html = event.clipboardData.getData("text/html");
      if (html) {
        const container = document.createElement("div");
        container.innerHTML = html;
        text = container.textContent ?? "";
      }
    }
    const start = node.selectionStart;
    const end = node.selectionEnd;
    const next = `${content.slice(0, start)}${text}${content.slice(end)}`.slice(0, 2000);
    setContent(next);
    requestAnimationFrame(() => {
      const position = Math.min(next.length, start + text.length);
      node.setSelectionRange(position, position);
    });
  }

  const align = element.style.align;
  const verticalAlign =
    element.style.verticalAlign === "middle"
      ? "center"
      : element.style.verticalAlign === "bottom"
        ? "flex-end"
        : "flex-start";

  return (
    <div
      ref={outerRef}
      className="absolute z-30"
      style={{
        left,
        top,
        width,
        height,
        transform: `translateY(-${shiftY}px)`,
      }}
    >
      <div
        className="h-full w-full"
        style={{ transform: `rotate(${element.rotation}deg)`, transformOrigin: "top left" }}
      >
        <div className="flex h-full w-full" style={{ alignItems: verticalAlign }}>
          <textarea
            ref={textareaRef}
            value={content}
            onChange={(event) => setContent(event.target.value.slice(0, 2000))}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            rows={1}
            spellCheck
            aria-label="Edit text on canvas"
            aria-multiline="true"
            placeholder="Type here"
            className="block resize-none overflow-hidden rounded-[2px] border border-brand-700 bg-[#fffaf4]/95 p-0 text-ink-950 shadow-lift outline-none ring-2 ring-brand-600/30"
            style={{
              width: "100%",
              height: autoFit ? boxHeight : "100%",
              fontFamily: fontCssStack(element.style.fontFamily, element.style.fontFallbackFamily),
              fontSize,
              fontWeight: element.style.weight,
              fontStyle: element.style.italic ? "italic" : "normal",
              lineHeight: element.style.lineHeight,
              letterSpacing: pointsToMm(element.style.letterSpacingPt) * scale,
              textAlign: align,
              color,
              whiteSpace: "pre-wrap",
              overflowWrap: "break-word",
              caretColor: color,
            }}
          />
        </div>
      </div>
    </div>
  );
}
