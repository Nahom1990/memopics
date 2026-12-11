# 0021 — Mobile editor reuses the canvas and caps preview memory

- **Status:** Accepted
- **Date:** 2026-12-06
- **Deciders:** Platform engineering
- **Related:** ADR 0013, ADR 0017, `spec.md` §6, `plan.md` Phase 5 task 5.6

## Context

Below 768 px the editor must be a real touch-first surface, not a notice. Phones
have limited GPU memory, safe-area insets, an on-screen keyboard and aggressive
backgrounding. A second editor implementation would double the bug surface and
drift from desktop commands.

## Decision

- Keep one Konva canvas and one editor store. `EditorMobile` is a responsive
  shell around the same canvas, commands, history and autosave. It adds bottom
  sheets for the existing panels, a horizontal spread carousel and a floating
  contextual toolbar.
- At `< 768 px`, hide rulers, multi-select and alignment chrome that need a
  mouse-sized canvas. Keep the full core path: select, move, duplicate, lock,
  delete, adjust, crop, change layout/theme, add/remove page, undo/redo, preview
  and pre-flight.
- Enforce touch targets of at least 44 px for navigation and contextual actions.
  Sheets are modal dialogs with focus on Close, Escape handling and a labelled
  backdrop.
- Handle `visualViewport` resize/scroll for the keyboard, `orientationchange`
  with a resize event, and `env(safe-area-inset-*)` padding. Pinch on the canvas
  zooms the view; pinch in crop mode zooms the photo inside its frame. Two-finger
  pan is handled by the canvas view.
- Cap adjusted-preview size at a **1100 px** longest edge on compact screens and
  **1800 px** on desktop, with a low-quality pass while dragging. The preview
  cache is **28 MB** on phones/low-memory devices and **72 MB** on desktop, with
  LRU eviction and diagnostics.
- Autosave uses the existing debounced/offline snapshot path. Backgrounding does
  not discard pending local edits.

## Consequences

- Mobile inherits every command and invariant automatically; desktop fixes apply
  to both shells.
- The 768 px breakpoint means tablets in landscape (1024 px) use the desktop
  editor, while phones and small tablets in portrait get sheets. The Phase 5 E2E
  suite exercises 390×844, 360×640, 1024×768 and 768×1024.
- Verification is browser-based (Playwright Chrome) because no physical iOS or
  Android device is available in this environment. Thermal throttling, iOS
  Safari rubber-banding and physical keyboard overlays remain a hardware QA item
  for Phase 10.
- Capping preview edge size trades some zoomed-in sharpness for predictable
  memory. Print output still uses originals in Phase 7.
