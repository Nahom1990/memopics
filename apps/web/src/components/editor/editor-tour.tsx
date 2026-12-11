"use client";

import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@photobook/ui";
import { useEffect, useState } from "react";

import { useCopy } from "@/components/client-copy";

const TOUR_KEY = "luma:editor-tour:v1";
const TOUR_EVENT = "luma:start-editor-tour";

const steps = [
  { title: "tourWelcomeTitle", body: "tourWelcomeBody" },
  { title: "tourPhotosTitle", body: "tourPhotosBody" },
  { title: "tourLayoutTitle", body: "tourLayoutBody" },
  { title: "tourAdjustTitle", body: "tourAdjustBody" },
  { title: "tourPreviewTitle", body: "tourPreviewBody" },
] as const;

export function EditorTour({ enabled }: { enabled: boolean }) {
  const t = useCopy("editor");
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let dismissed = false;
    try {
      dismissed = window.localStorage.getItem(TOUR_KEY) === "dismissed";
    } catch {
      dismissed = false;
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!dismissed) setOpen(true);
    const start = () => {
      setStep(0);
      setOpen(true);
    };
    window.addEventListener(TOUR_EVENT, start);
    return () => window.removeEventListener(TOUR_EVENT, start);
  }, [enabled]);

  function finish() {
    try {
      window.localStorage.setItem(TOUR_KEY, "dismissed");
    } catch {
      // Storage unavailable; the tour still closes for this session.
    }
    setOpen(false);
  }

  const current = steps[step]!;
  const last = step === steps.length - 1;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) finish();
      }}
    >
      <DialogContent className="w-[min(92vw,480px)]">
        <DialogHeader>
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-500">
            {t("tourProgress", { current: step + 1, total: steps.length })}
          </p>
          <DialogTitle>{t(current.title)}</DialogTitle>
          <DialogDescription>{t(current.body)}</DialogDescription>
        </DialogHeader>
        <div className="flex gap-1" aria-hidden>
          {steps.map((entry, index) => (
            <span
              key={entry.title}
              className={`h-1.5 flex-1 rounded-full ${index <= step ? "bg-brand-700" : "bg-line"}`}
            />
          ))}
        </div>
        <DialogFooter className="flex-row items-center justify-between">
          <button
            type="button"
            onClick={finish}
            className="text-xs font-semibold text-ink-600 underline-offset-2 hover:underline"
          >
            {t("tourSkip")}
          </button>
          <span className="flex gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={step === 0}
              onClick={() => setStep((value) => Math.max(0, value - 1))}
            >
              {t("tourBack")}
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => {
                if (last) finish();
                else setStep((value) => value + 1);
              }}
            >
              {last ? t("tourDone") : t("tourNext")}
            </Button>
          </span>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function restartEditorTour(): void {
  try {
    window.localStorage.removeItem(TOUR_KEY);
  } catch {
    // Ignore storage failures.
  }
  window.dispatchEvent(new Event(TOUR_EVENT));
}
