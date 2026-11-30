# @photobook/ui

Design tokens and accessible base components for the storefront, editor and admin.

- `src/tokens.json` is the single source of truth for colour, type, spacing, radius,
  shadow and motion tokens.
- `tailwind-preset.ts` exposes those tokens to Tailwind CSS.
- `src/components/*` contains Radix-based primitives (Button, Input, Chip, Card,
  Dialog, Sheet, Accordion, Toast) with keyboard and screen-reader behaviour.
- `pnpm storybook` runs Storybook with the axe accessibility panel on port 6006.

Consumers must include the UI source in their Tailwind `content` globs and use the
shared preset. No third-party brand assets or icons are bundled.
