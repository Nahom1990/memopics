import { clsx, type ClassValue } from "clsx";

/**
 * Joins conditional class names. Most UI primitives only append a consumer
 * override, so a plain join keeps the initial client bundle small.
 */
export function cn(...inputs: ClassValue[]): string {
  return clsx(inputs);
}
