"use client";

import { buttonVariants, cn, type ButtonProps } from "@photobook/ui";
import Link from "next/link";
import type { ComponentProps } from "react";

type ButtonLinkProps = Omit<ComponentProps<typeof Link>, "className"> &
  Pick<ButtonProps, "variant" | "size"> & {
    className?: string;
  };

/**
 * A link styled as a button. Keeping this separate from Button avoids cloning
 * a Next.js Link through a slot during hydration.
 */
export function ButtonLink({ className, variant, size, ...props }: ButtonLinkProps) {
  return <Link className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
