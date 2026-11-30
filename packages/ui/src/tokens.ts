import rawTokens from "./tokens.json";

/**
 * Design tokens for programmatic use (charts, canvas, PDF themes, tests).
 * CSS/Tailwind consumers should use the generated utility classes from the preset.
 */
export const tokens = rawTokens;

export type DesignTokens = typeof tokens;
