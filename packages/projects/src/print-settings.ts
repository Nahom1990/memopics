import { z } from "zod";

import { bindingKeys, configurePrintSettings, getProductRules, type BindingKey } from "./rules";

const spineWidthSchema = z.number().min(0).max(100);

export const printSettingsSchema = z.object({
  bindings: z
    .object({
      hardcover: spineWidthSchema.optional(),
      layflat: spineWidthSchema.optional(),
      wireo: spineWidthSchema.optional(),
    })
    .optional(),
  minSpineTextWidthMm: spineWidthSchema.optional(),
});

export type PrintSettingsInput = z.infer<typeof printSettingsSchema>;

export interface PrintSettings {
  bindings: Record<BindingKey, number>;
  minSpineTextWidthMm: number;
}

function defaultSpineWidths(): Record<BindingKey, number> {
  const result = {} as Record<BindingKey, number>;
  const rules = getProductRules();
  for (const key of bindingKeys) {
    const binding = rules.bindings.find((entry) => entry.key === key);
    result[key] = key === "wireo" ? 0 : (binding?.spineWidthMm ?? 10);
  }
  return result;
}

export function defaultPrintSettings(): PrintSettings {
  return {
    bindings: defaultSpineWidths(),
    minSpineTextWidthMm: getProductRules().minSpineTextWidthMm ?? 6,
  };
}

/** Coerces stored or submitted settings into a complete, valid shape. */
export function resolvePrintSettings(input: unknown): PrintSettings {
  const defaults = defaultPrintSettings();
  const parsed = printSettingsSchema.safeParse(input);
  if (!parsed.success) return defaults;
  const data = parsed.data;
  return {
    bindings: {
      hardcover: data.bindings?.hardcover ?? defaults.bindings.hardcover,
      layflat: data.bindings?.layflat ?? defaults.bindings.layflat,
      wireo: 0,
    },
    minSpineTextWidthMm: data.minSpineTextWidthMm ?? defaults.minSpineTextWidthMm,
  };
}

/** Applies persisted print settings to the active runtime product rules. */
export function applyPrintSettings(input: unknown): PrintSettings {
  const settings = resolvePrintSettings(input);
  configurePrintSettings(settings);
  return settings;
}

export function resetPrintSettings(): void {
  configurePrintSettings(null);
}
