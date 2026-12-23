# Auto-fill specification

Status: implemented in Phase 5B · Last updated 2026-12-12

Auto-fill is a deterministic, local, rule-based placement engine in
`packages/document/src/autofill.ts`. It never calls the AI service and never
uses randomness. Given the same document, photos and options it produces the
same result.

## 1. When it runs

- **New project:** the API copies the published template document. On first
  editor open, the customer editor runs auto-fill when the project
  `autoFill` choice is `true` and all template photo slots are still empty.
- **Re-fill:** the customer can run **Auto-fill photos now** from project
  settings at any time.
- **Manual projects:** `autoFill = false` leaves template photo slots empty;
  dynamic text is still filled.
- **Template preview:** admins can fill a draft with 12/20/40/100 synthetic
  photos. Nothing is saved.
- **Manual mode** (`mode: "manual"`) leaves every photo slot empty even if
  photos exist. The choice is stored on the project, not as a product field.

No fill silently overwrites an existing customer placement unless the customer
explicitly re-runs auto-fill. Re-fill is one history step and can be undone with
Undo.

## 2. Inputs

- The template document (cover + interior spreads).
- Ready photos with width, height, optional EXIF `capturedAt`, upload
  `createdAt`, blur score, warnings, DPI and face boxes.
- Title, optional place and optional date range.
- Project-level auto-fill choice.

Only photos in `ready` or `warning` state are offered. Failed, uploading and
processing photos are ignored.

## 3. Photo ordering

Chronological order is:

1. `capturedAt` (EXIF) when present.
2. Upload `createdAt` as fallback.
3. Photo id as a stable tie-breaker.

This makes albums follow the story, even if uploads arrive out of order.

## 4. Slot ordering

Slots are collected from cover then interior spreads, in document order.

Their fill priority is:

```
role score (hero 100, standard 50, detail 20) + explicit priority (0–99)
```

Higher totals fill first; ties break by spread index then element index. The
cover hero is therefore filled with the best candidate, while detail slots get
the remaining chronological photos.

## 5. Matching

For each slot:

1. Prefer unused photos.
2. Prefer photos whose orientation matches the slot
   (`portrait`, `landscape`, `square`; `any` accepts all).
3. If no orientation match exists, choose the unused photo with the closest
   aspect ratio (log-distance), then fall back to chronological order.
4. Hero slots rank the orientation-matched pool by a quality score:

```
quality = resolution component * 0.55
        + sharpness component * 0.45
        - warning penalty
```

Resolution caps at 18 MP, sharpness at a blur score of 180, and each warning
subtracts 0.12 up to a 0.8 penalty. Ties break by capture time.

If there are more slots than unused photos, remaining slots reuse the best
available photos and a `duplicate-photo` warning is emitted. Required empty
slots emit `empty-required-slot`.

## 6. Repeatable and optional spreads

- When photos outnumber slots, repeatable spreads are duplicated in document
  order up to their `maxRepeats`. Copies receive new spread, page and element
  ids, and their photo slots are empty.
- When photos are fewer than slots, optional spreads are removed from the end
  while the remaining count can still hold the photos. The cover and at least
  one interior spread are always kept.
- Every duplication or removal updates the product page count and recomputes
  the cover spine. End papers are preserved.
- All decisions are reflected in `duplicatedSpreads` and `removedSpreads` in the
  result and in the admin test preview.

## 7. Text

After photos, text slots and ordinary text elements are filled:

- `{{title}}` → project title (trimmed to 120 characters; fallback “My photo book”).
- `{{year}}` → current year.
- `{{date}}` → fill date as `YYYY-MM-DD`.
- `{{date_range}}` → explicit range, otherwise the earliest–latest capture date,
  otherwise the fill date.
- `{{place}}` → explicit place, otherwise the project title.

A field (`title`, `date`, `date_range`, `place`) fills the element content when
there was no explicit placeholder. Placeholder replacement is one-shot.
`autoFit` is switched on where the template requests it.

## 8. Outputs and warnings

The result contains:

- the filled document (Zod-parsed and safe to save);
- used and unused photo ids (unused photos remain in the tray);
- warnings (`no-photos`, `not-enough-photos`, `empty-required-slot`,
  `duplicate-photo`, `low-resolution`);
- duplicated and removed spread counts.

The customer sees leftover photos in the tray and can replace any slot. Low
resolution is advisory; print-critical resolution remains in preflight.

## 9. Undo and save behaviour

Re-fill replaces the whole document in one history entry labelled
“Auto-fill photos”. Undo restores the previous placements exactly. The normal
autosave queue then persists the new revision. There is no separate “auto-fill
mode” that could reappear later.

## 10. Performance

The engine is linear in slots × photos, with small constant factors and no I/O.
The reproducible 100-photo scenario (20 spreads, 40 pages, 100 photos, 30
iterations) measured min 7.29 ms, median 8.18 ms, p95 9.69 ms and max 35.74 ms,
well inside the 1-second budget. The full result and deterministic hash are in
`docs/performance/phase-5b-template-autofill.json`, generated with
`pnpm exec tsx scripts/template-perf.mjs`. The unit suite also asserts the result
shape and deterministic ordering. Photo loading and image decoding happen
outside the engine, so the UI can show progress while the fill itself stays
synchronous and fast.

## 11. Non-goals

- Face-aware cropping (Phase 6).
- Semantic/scene grouping (Phase 6).
- Aesthetic ranking or LLM captions (Phase 6).
- Cloud rendering or AI calls. Auto-fill works offline.
