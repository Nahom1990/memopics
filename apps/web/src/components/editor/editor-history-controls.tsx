"use client";

import { Button } from "@photobook/ui";
import { useEffect } from "react";

import { useCopy } from "@/components/client-copy";

import { HistoryIcon, RedoIcon, UndoIcon } from "./editor-icons";
import { useEditorStore } from "./editor-store";
import { HistoryDialog } from "./editor-top-bar";

export function useHistoryShortcuts(): void {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) ||
          target.isContentEditable ||
          target.closest('[role="dialog"]'))
      ) {
        return;
      }
      const store = useEditorStore.getState();
      if (!(event.metaKey || event.ctrlKey)) return;
      const key = event.key.toLowerCase();
      if (key === "z") {
        event.preventDefault();
        if (event.shiftKey) store.redo();
        else store.undo();
      } else if (key === "y") {
        event.preventDefault();
        store.redo();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}

export function EditorHistoryControls() {
  const t = useCopy("editor");
  const canUndo = useEditorStore((state) => Boolean(state.history?.canUndo));
  const canRedo = useEditorStore((state) => Boolean(state.history?.canRedo));
  const undoLabel = useEditorStore((state) => state.history?.undoLabel ?? null);
  const redoLabel = useEditorStore((state) => state.history?.redoLabel ?? null);
  const undo = useEditorStore((state) => state.undo);
  const redo = useEditorStore((state) => state.redo);
  const historyOpen = useEditorStore((state) => state.historyOpen);
  const setHistoryOpen = useEditorStore((state) => state.setHistoryOpen);
  const historyItems = useEditorStore((state) => state.historyItems);
  const jumpToHistory = useEditorStore((state) => state.jumpToHistory);

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-9 w-9"
        aria-label={undoLabel ? `${t("undo")}: ${undoLabel}` : t("undo")}
        title={undoLabel ? `${t("undo")}: ${undoLabel}` : t("undo")}
        disabled={!canUndo}
        onClick={undo}
      >
        <UndoIcon className="h-4 w-4" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-9 w-9"
        aria-label={redoLabel ? `${t("redo")}: ${redoLabel}` : t("redo")}
        title={redoLabel ? `${t("redo")}: ${redoLabel}` : t("redo")}
        disabled={!canRedo}
        onClick={redo}
      >
        <RedoIcon className="h-4 w-4" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-9 w-9"
        aria-label={t("history")}
        title={t("history")}
        onClick={() => setHistoryOpen(true)}
      >
        <HistoryIcon className="h-4 w-4" />
      </Button>
      <HistoryDialog
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        items={historyItems}
        onJump={jumpToHistory}
      />
    </>
  );
}
