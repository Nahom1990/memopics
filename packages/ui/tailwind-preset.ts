import type { Config } from "tailwindcss";

import tokens from "./src/tokens.json";

// JSON imports widen tuples; Tailwind's fontSize type needs the tuple shape.
const fontSize = tokens.fontSize as unknown as Record<string, [string, { lineHeight: string }]>;

/**
 * Single source of truth for the product design language.
 * Apps opt in with `presets: [preset]` and scan the UI package source.
 */
const preset: Partial<Config> = {
  darkMode: ["class"],
  theme: {
    extend: {
      colors: tokens.colors,
      fontFamily: tokens.fontFamily,
      fontSize,
      spacing: tokens.spacing,
      borderRadius: tokens.borderRadius,
      boxShadow: tokens.boxShadow,
      transitionDuration: tokens.transitionDuration,
      transitionTimingFunction: tokens.transitionTimingFunction,
      borderColor: {
        DEFAULT: tokens.colors.line,
      },
      ringColor: {
        DEFAULT: tokens.colors.brand[600],
      },
      ringOffsetColor: {
        DEFAULT: tokens.colors.surface.DEFAULT,
      },
      screens: {
        xs: "360px",
        sm: "640px",
        md: "768px",
        lg: "1024px",
        xl: "1280px",
        "2xl": "1536px",
      },
      maxWidth: {
        prose: "68ch",
      },
    },
  },
};

export default preset;
