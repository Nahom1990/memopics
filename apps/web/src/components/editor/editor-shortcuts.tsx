"use client";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@photobook/ui";
import { useEffect, useMemo, useState } from "react";

import { useCopy } from "@/components/client-copy";

interface ShortcutRow {
  label: string;
  mac: string;
  windows: string;
}

export function EditorShortcuts({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useCopy("editor");
  const isMac = useMemo(() => {
    if (typeof navigator === "undefined") return false;
    return /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent);
  }, []);
  const rows: ShortcutRow[] = [
    { label: t("shortcutUndo"), mac: "⌘ Z", windows: "Ctrl Z" },
    { label: t("shortcutRedo"), mac: "⇧ ⌘ Z", windows: "Ctrl Shift Z" },
    { label: t("shortcutDuplicate"), mac: "⌘ D", windows: "Ctrl D" },
    { label: t("shortcutDelete"), mac: "⌫", windows: "Delete" },
    { label: t("shortcutNudge"), mac: "Arrows", windows: "Arrows" },
    { label: t("shortcutNudgeFast"), mac: "⇧ Arrows", windows: "Shift Arrows" },
    { label: t("shortcutPan"), mac: "Space + drag", windows: "Space + drag" },
    { label: t("shortcutZoom"), mac: "⌘ + scroll", windows: "Ctrl + scroll" },
    { label: t("shortcutSpreads"), mac: "Page Up / Page Down", windows: "Page Up / Page Down" },
    { label: t("shortcutCrop"), mac: "Double-click photo", windows: "Double-click photo" },
    { label: t("shortcutHistory"), mac: "⌘ ⌥ Z", windows: "Ctrl Alt Z" },
    { label: t("shortcutHelp"), mac: "?", windows: "?" },
  ];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[86vh] w-[min(94vw,560px)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("shortcuts")}</DialogTitle>
          <DialogDescription>{t("shortcutsAccessible")}</DialogDescription>
        </DialogHeader>
        <table className="w-full border-collapse text-left text-sm">
          <caption className="sr-only">{t("shortcuts")}</caption>
          <thead>
            <tr className="border-b border-line text-[10px] uppercase tracking-[0.12em] text-ink-500">
              <th scope="col" className="py-2 pr-2 font-semibold">
                {t("shortcutAction")}
              </th>
              <th scope="col" className="py-2 pl-2 font-semibold">
                {isMac ? t("mac") : t("windows")}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label} className="border-b border-line/60">
                <th scope="row" className="py-1.5 pr-2 text-left font-medium text-ink-800">
                  {row.label}
                </th>
                <td className="py-1.5 pl-2">
                  <kbd className="rounded border border-line bg-surface-muted px-1.5 py-0.5 font-mono text-[11px] text-ink-700">
                    {isMac ? row.mac : row.windows}
                  </kbd>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-[11px] leading-relaxed text-ink-600">{t("shortcutsNote")}</p>
      </DialogContent>
    </Dialog>
  );
}

/** Registers the global "?" shortcut without hijacking typing in fields. */
export function useShortcutHelp(): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.key === "?" || (event.key === "/" && event.shiftKey)) {
        event.preventDefault();
        setOpen((value) => !value);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return [open, setOpen];
}
