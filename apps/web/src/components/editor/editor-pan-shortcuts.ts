"use client";

import { useEffect } from "react";

import { useEditorStore } from "./editor-store";

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) ||
    target.isContentEditable ||
    Boolean(target.closest('[contenteditable="true"]')) ||
    Boolean(target.closest('[role="dialog"]'))
  );
}

/** H toggles the pan tool, Escape exits it, and 0 fits the book to screen. */
export function useEditorPanShortcuts(): void {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTypingTarget(event.target)) return;
      const store = useEditorStore.getState();
      const key = event.key.toLowerCase();
      if (key === "h") {
        event.preventDefault();
        store.togglePanTool();
        return;
      }
      if (key === "0") {
        event.preventDefault();
        store.fitToScreen();
        return;
      }
      if (event.key === "Escape" && store.panTool) {
        event.preventDefault();
        store.setPanTool(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
