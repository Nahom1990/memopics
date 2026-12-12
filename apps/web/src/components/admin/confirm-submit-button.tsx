"use client";

import { Button } from "@photobook/ui";
import type { ReactNode } from "react";

interface ConfirmSubmitButtonProps {
  children: ReactNode;
  message: string;
  name?: string;
  value?: string;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
  className?: string;
}

/**
 * A submit button that asks for confirmation before the form is submitted.
 * Native confirm dialogs are intentionally used here: destructive admin
 * actions are rare, and the browser dialog is keyboard accessible with zero
 * extra focus-management code.
 */
export function ConfirmSubmitButton({
  children,
  message,
  name,
  value,
  variant = "secondary",
  size = "md",
  className,
}: ConfirmSubmitButtonProps) {
  return (
    <Button
      type="submit"
      variant={variant}
      size={size}
      className={className}
      {...(name ? { name } : {})}
      {...(value ? { value } : {})}
      onClick={(event) => {
        if (!window.confirm(message)) event.preventDefault();
      }}
    >
      {children}
    </Button>
  );
}
