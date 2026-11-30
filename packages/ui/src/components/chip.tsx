"use client";

import * as React from "react";

import { cn } from "../lib/cn";

export interface ChipProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  selected?: boolean;
}

const Chip = React.forwardRef<HTMLButtonElement, ChipProps>(function Chip(
  { className, selected = false, type = "button", ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      aria-pressed={selected}
      className={cn(
        "inline-flex min-h-11 items-center justify-center rounded-full border px-4 text-sm font-medium transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:pointer-events-none disabled:opacity-50",
        selected
          ? "border-brand-700 bg-brand-700 text-white"
          : "border-line bg-surface-raised text-ink-900 hover:bg-surface-muted",
        className,
      )}
      {...props}
    />
  );
});

Chip.displayName = "Chip";

export { Chip };
