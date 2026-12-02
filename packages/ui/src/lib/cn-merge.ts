import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/**
 * Resolves conflicting Tailwind utilities. Used by overlay primitives that
 * accept layout overrides; those components are loaded on demand.
 */
export function cnMerge(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
