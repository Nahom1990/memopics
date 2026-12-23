# Implementation Plan (plan.md)

Read `spec.md` first. This plan defines the **order of work**, per-phase tasks, deliverables and exit criteria for a production-grade build. Follow it strictly.

---

## 0. Operating rules for the coding agent

1. **One phase at a time.** Do not start the next phase until the current one is complete, all checks pass, `progress.md` is updated and the owner says “continue”. Stop and report at the end of each phase.
2. **Read before writing.** At the start of every session read `spec.md`, `plan.md`, and `docs/progress.md`, then inspect the repo state.
3. **Small, reviewable commits** (Conventional Commits). Work on branches (`phase-N/<topic>`); open PRs with description + checklist if a Git remote exists. Never commit secrets.
4. **Tests with code.** Write tests alongside features. A task is not done if tests, lint, typecheck or build fail.
5. **Ask when blocked, decide when not.** For genuinely owner-dependent decisions (payment provider, brand name, domain, hosting provider, legal text), implement behind an abstraction/config, use a placeholder, and list it under “Open questions” in `progress.md`. For technical decisions, choose per `spec.md`, and record an ADR in `docs/adr/` when deviating or choosing between options.
6. **No scope creep.** Out-of-scope ideas go in `docs/backlog.md`.
7. **Production mindset**: validation, error handling, logging, security, accessibility, performance budgets from the very first commit — not “later”.
8. **Originality**: never copy third-party branding/assets/code verbatim. Use licensed/open assets; record licences in `docs/licenses.md`.
9. **Keep docs truthful**: if reality differs from spec, update the spec via ADR and note it in progress.

### progress.md rules (mandatory)
Maintain `docs/progress.md`. Structure:

```md
# Progress

## Status board
| Phase | Title | Status | Completed |
|---|---|---|---|
| 0 | Foundations | ⬜ / 🟦 in progress / ✅ done | date |

## Phase N — Title
### Checklist
- [x] Task N.1 — short description
- [ ] Task N.2 — …
### Summary (what I did, in small lines)
- one short line per meaningful change (≤ 15 words each)
### Decisions & deviations
- ADR links / reasons
### How to run / verify
- exact commands
### Test & quality results
- unit: X passed · e2e: Y passed · coverage: Z% · lighthouse: …
### Known issues / follow-ups
### Open questions for owner
```
- Tick `[x]` only when the task’s acceptance criteria are verifiably met.
- Update progress.md **as you go** (after each task), and write the **Summary** (small lines) when the phase is finished.
- Keep a running **Changelog** of notable repo-wide changes at the bottom.

### Phase completion gate (every phase)
- [ ] All tasks ticked; acceptance criteria verified
- [ ] `pnpm lint && pnpm typecheck && pnpm test && pnpm build` pass
- [ ] E2E for the phase’s user flows pass
- [ ] Responsive check: 360 / 768 / 1280 px
- [ ] Accessibility: axe has 0 serious/critical issues on touched screens
- [ ] Docs updated (README, ADRs, `.env.example`)
- [ ] `progress.md` complete with summary
- [ ] App runs from a clean clone using documented commands

---

## Phase 0 — Foundations & tooling

**Goal:** a clean, reproducible, CI-backed monorepo skeleton.

Tasks
- 0.1 Create monorepo (pnpm + Turborepo) with layout from spec §11.2. Node LTS pinned (`.nvmrc`, `engines`).
- 0.2 TypeScript strict base config, ESLint, Prettier, EditorConfig, Husky + lint-staged, commitlint.
- 0.3 `packages/ui` design tokens + Tailwind preset (colours, type scale, spacing, radius, shadows, motion), base components scaffold (Button, Input, Chip, Card, Dialog, Sheet, Accordion, Toast) on Radix; Storybook (or Ladle) with a11y addon.
- 0.4 `apps/web` Next.js app (App Router), `apps/api`, `apps/worker`, `services/ai` skeletons each with a health endpoint.
- 0.5 `docker-compose.yml`: Postgres, Redis, MinIO, Mailpit, AI service; `make`/`pnpm dev` one-command start; seed scripts placeholder.
- 0.6 Env management: typed env validation (Zod) per app, `.env.example`, no secrets in git, secret scanning (gitleaks).
- 0.7 CI (GitHub Actions): install cache, lint, typecheck, unit, build, Docker build, CodeQL, dependency audit; PR template; CODEOWNERS.
- 0.8 Logging (pino) + request IDs + error handling conventions; Sentry wiring (DSN optional).
- 0.9 Docs: README (≤15-min onboarding), `docs/adr/0001-record-architecture-decisions.md`, ADR for monorepo/tooling, `docs/progress.md` initial, `docs/backlog.md`, `docs/licenses.md`.

Exit criteria: fresh clone → `pnpm i && pnpm dev` boots all services; CI green; Storybook runs; health checks pass.

---

## Phase 1 — Data model, auth & catalog backend

**Goal:** database, migrations, auth, catalog APIs and seed content.

Tasks
- 1.1 DB schema + migrations for users/sessions, catalog (groups, series, templates, template_groups, themes), site_settings, projects (stub), files; indexes & constraints.
- 1.2 Auth: Auth.js (email magic link via Mailpit locally, Google OAuth), guest sessions, RBAC (guest/customer/designer/admin), admin 2FA scaffold.
- 1.3 API foundations: Fastify/Nest app, Zod validation, OpenAPI generation, RFC 7807 errors, rate limiting, CORS, security headers, request logging, idempotency middleware.
- 1.4 Catalog endpoints (groups, series, templates with filter by group/sub-group, template detail), content endpoints (FAQ, about, settings).
- 1.5 Seed: all 13 series + Custom, filter groups and gift sub-groups per spec §4.2, sample templates (≥ 2 per series, original placeholder imagery), FAQ, About copy, social links config.
- 1.6 Generated typed API client package used by web.
- 1.7 Tests: unit (domain), integration (API + real Postgres via testcontainers), auth flow tests, authorization matrix tests.

Exit criteria: `GET /v1/catalog/templates?group=travel` returns the right templates; auth works end-to-end locally; migrations apply/rollback cleanly; test coverage ≥ 80% on domain code.

---

## Phase 2 — Public storefront

**Goal:** the aesthetic, responsive public site.

Tasks
- 2.1 Layout shell: header (Home · FAQ · About, CTA, account), mobile menu, footer with socials (TikTok, Instagram, Facebook, WhatsApp, Telegram, YouTube, Pinterest) + nav + legal links, all from site settings.
- 2.2 Home: hero, how-it-works, filter bar (All + groups + sub-groups incl. Gifts recipients), responsive template grid with cards (image, title, from-price, tags, “Start my design”), URL-synced filters, SSR, empty/loading/error states.
- 2.3 Template detail page/modal: gallery, description, sizes/bindings overview, price-from, CTA; Custom template card.
- 2.4 FAQ page (accordion, JSON-LD) and About page (team, vision, story).
- 2.5 SEO: metadata, OG images, sitemap, robots, structured data, canonical URLs.
- 2.6 Performance: image optimisation, fonts self-hosted with `font-display`, code-splitting, budgets enforced in CI (Lighthouse CI).
- 2.7 Accessibility pass, reduced-motion, keyboard/focus, skip link.
- 2.8 Cookie consent + legal pages scaffolding (placeholder text flagged for owner/legal review).
- 2.9 Tests: component tests, Playwright e2e (filter flows on mobile + desktop viewport), visual regression snapshots, Lighthouse thresholds (Perf ≥ 90, A11y ≥ 95, SEO ≥ 95 on Home).

Exit criteria: site looks polished at 360/768/1280; filters correct; budgets met; “Start my design” navigates to project creation (stub).

---

## Phase 3 — Project creation & upload pipeline

**Goal:** users create projects and upload photos reliably (min 20, incremental).

Tasks
- 3.1 Project domain: create from template/Custom, product config (size/binding/cover) with rules from spec §9, guest ↔ user claim, “My projects” page.
- 3.2 Storage layer: S3 abstraction, buckets/prefixes, presigned multipart uploads (init/part/complete/abort), size/type limits, lifecycle rules for abandoned uploads.
- 3.3 Upload UI: drag-drop/picker/camera roll, per-file progress, pause/resume/retry, concurrency control, offline handling, incremental counter UX (“5 of 20 added — add 15 more”), thumbnails grid, remove file, Continue disabled until ≥ 20 ready.
- 3.4 Worker image pipeline (spec §7): validation, HEIC conversion, EXIF, derivatives, hashes, blur/exposure stats, face boxes, DPI per product size; idempotent jobs, retries, DLQ, limits.
- 3.5 Realtime status (SSE) from worker → client; warnings (low-res, duplicates, corrupt) shown per photo.
- 3.6 Mode choice screen: Manual vs Smart creation (Smart disabled/“coming soon” until Phase 6 behind feature flag).
- 3.7 Security: file sniffing, image-bomb limits, presigned URL scoping, optional ClamAV, rate limits, quota per user/guest.
- 3.8 Cleanup jobs: abandoned drafts/uploads per retention config.
- 3.9 Tests: upload integration tests with MinIO, worker unit tests with fixture images (incl. HEIC, rotated EXIF, huge image), e2e upload of 5+15 photos, failure/resume scenarios.

Exit criteria: user can upload 20+ photos in batches, see processing/warnings, resume after refresh; derivatives generated; limits enforced.

---

## Phase 4 — Editor core

**Goal:** a solid manual editor with the layout from spec §6.

Tasks
- 4.1 **Spike + ADR**: canvas tech (Konva vs alternatives) with a 40-photo-spread performance test; decide and record.
- 4.2 `packages/document`: Document schema (Zod), commands/patches (Immer), undo/redo history stack, migrations framework, invariants/validation, fixtures, property-based tests.
- 4.3 Editor shell: top bar (back, undo, redo, history, project settings, price meter, save, preview, order), left rail tabs, canvas area, bottom page strip with one-page/all-pages toggle, zoom, prev/next page.
- 4.4 Canvas engine: spread/page rendering with bleed/safe/spine guides, selection, transform (move/resize/rotate), snapping + smart guides, z-order, lock/duplicate/delete, copy/paste, keyboard shortcuts, touch gestures.
- 4.5 Elements: photo frames (drop from tray, swap by drag, pan/zoom inside frame), text (rich style controls, theme text styles, fonts self-hosted, Ge’ez/emoji fallback), shapes (rectangle, ellipse, line), QR code, stickers.
- 4.6 Left panels: Images tray (sort, hide used, used counter, add more photos, delete with warning), Backgrounds (colours, favourites, custom colour, patterns, “edit background”), Layouts (one-page, spread, cover front/back lists; applies keeping photos), Templates tab (theme application with confirm + undo), Stickers.
- 4.7 Page management: add/duplicate/remove/reorder spreads respecting binding rules; cover as back|spine|front with computed spine width; non-editable end papers.
- 4.8 Persistence: document API (`If-Match` revision), debounced autosave with offline queue, conflict handling UI, save status indicator, version snapshots.
- 4.9 Layout library v1: ≥ 40 one-page and ≥ 40 spread layouts + 12 cover layouts as data (JSON) in `packages/layout`, tagged by photo count/orientation; layout preview thumbnails auto-generated.
- 4.10 Seed ≥ 3 complete themes (Minimal, Bold, Creative) with fonts/palettes/backgrounds/stickers (original assets).
- 4.11 Tests: unit (commands, history), component tests, Playwright e2e (add photo, move, undo/redo, change layout, text edit, autosave reload), performance test (60 fps target measured), a11y for non-canvas UI.

Exit criteria: user can build a complete book manually; reload restores exactly; undo/redo reliable; perf target met on mid-range laptop.

---

## Phase 5 — Editor advanced features & mobile

Tasks
- 5.1 Image adjustments (spec §6.4): parameters model, GPU preview filters, filter presets, auto-enhance, reset, per-photo and “apply to all” options.
- 5.2 Crop tool UX (aspect presets, straighten), face-safe crop hints, DPI badges and warnings on frames.
- 5.3 Pre-flight panel (spec §6.6) with clickable issues; blocks Order if critical issues unless user explicitly overrides (configurable).
- 5.4 Preview mode (full-screen, spread navigation, optional page-flip) and read-only share link (flag).
- 5.5 History panel with named steps; keyboard shortcuts dialog; help/onboarding tour.
- 5.6 Mobile/tablet editor: bottom sheets, carousel page strip, touch-first selection/toolbar, pinch-zoom; verify core path on iOS Safari/Android Chrome.
- 5.7 Accent-colour customisation (2–3 colours) applied across theme elements.
- 5.8 Layout feedback widget + basic analytics events.
- 5.9 Tests: adjustment math unit tests + golden images, e2e on mobile viewport, visual regression for editor chrome.

Exit criteria: full-featured editor on desktop; usable core flow on phone; adjustments non-destructive and persisted.

---

## Phase 5B — Admin, designer mode and template system

**Goal:** a secure staff back office, versioned templates, a template-mode editor, storefront preview/auto-fill and audited designer access.

**Status (2026-12-12):** Phase 5B is complete: 5B.1–5B.7 implemented, documented and verified by the Phase 5B gate. Phase 6 is not started.

Tasks
- [x] 5B.1 **Admin and designer sign-in, 2FA, roles.**
  - [x] First-admin CLI bootstrap with one-time setup link; no default credentials or admin signup.
  - [x] Mandatory TOTP enrolment/verification, QR/manual key, hashed single-use recovery codes, step-up, audited 2FA reset.
  - [x] Short admin sessions/idle timeout, invitations, user list/roles/disable, last-admin protection, audit viewer, CSRF/origin checks, rate limits, lockout, no enumeration, `noindex`.
  - [x] Permission matrix and 5B.1 authorization/IDOR tests.
- [x] 5B.2 **Admin shell.**
  - [x] `/admin` layout, sidebar, top bar/role badge/breadcrumbs, responsive tablet/desktop and phone notice.
  - [x] Dashboard counts/recent templates/recent projects/needs-attention, accessible and keyboard navigable.
- [x] 5B.3 **Template data model and versioning.**
  - [x] Immutable published template versions, one draft/one published, project template id + version, rollback, starter seed/import, ADR 0023.
  - [x] `docs/templates-spec.md` and complete typed model: tags, gallery/preview descriptors, sizes/bindings, min/max pages, featured flag, locale-ready keys, explicit unpublished status and reversible migration `0008_template_model`.
  - [x] Complete theme model: palette, 2–3 accent options, Latin + Amharic font pairing, text styles, background/sticker sets and default adjustment look.
  - [x] Sample-asset licence/public-use metadata, publish blocking and audited admin override.
  - [x] Unpublish/archive/restore and hard-delete rules; repeatable verified import of existing templates without storefront regression.
- [x] 5B.4 **Template mode in the editor.**
  - [x] Admin-only editor reuse, photo/text slot marking, locks, autosave/conflict handling, theme presets, layouts/backgrounds/stickers/adjustments, preflight.
  - [x] Photo-slot options (orientation, role, priority, may-be-empty, separate sample photo).
  - [x] Text-slot options (prompt, max characters, auto-fit, field type, `{title}`, `{date_range}`, `{place}`).
  - [x] Explicit per-element customer-editability, page types, repeatable spreads with min/max, optional pages and min/max page rules.
  - [x] Editable theme panel, reusable layout saving, duplicate/bulk variant, test-photo preview at 12/20/40/100 photos.
  - [x] Full template preflight (cover, slots, safe area, sample DPI, licences, Amharic font, metadata, binding/page rules, cover-wrap limit) and 20-spread perf report.
- [x] 5B.5 **Template management.**
  - [x] Template list/create/search/status filter, publish/rollback, licensed asset registry, catalog group/series rename/reorder/hide, audit.
  - [x] List filters/sort/thumbnails/last-editor/usage/bulk actions; full catalog edit form, licensed cover/gallery CDN URLs and storefront card/detail preview.
  - [x] Publish-time preview descriptors, cache revalidation, unpublish/archive/restore, version diffs and destructive confirmations.
  - [x] Catalog create and template assignment UI; SVG sanitisation, public-use flag, usage tracking and delete guards.
  - [x] Admin list pagination/performance with 500 templates and required screenshots.
  - [x] Deliberate follow-up: direct binary asset upload and rendered preview images wait for the Phase 7 renderer/media pipeline; the supported path is licensed CDN URL registration plus server-side SVG sanitisation.
- [x] 5B.6 **Customer preview, start and auto-fill.**
  - [x] Storefront gallery flip-through, published-version preview, start from the published version, deterministic fill from upload order.
  - [x] Published preview descriptors, storefront revalidation and code-split preview that keeps the document/editor bundle off the initial gallery chunk.
  - [x] Full rule-based fill: EXIF/date ordering, quality ranking, orientation matching, priorities/empty slots, repeatable/optional pages, duplicate warning and leftover photos.
  - [x] `{date_range}`/`{place}` text fields, manual-vs-auto choice, one-step undoable “Re-fill”, `docs/autofill.md` and the <1 s performance proof.
- [x] 5B.7 **Designer access to customer projects.**
  - [x] Staff project list/search/open and audited staff views.
  - [x] Explicit “Designer edit” banner, audit/history labels for staff edits, project lock/revision notice, customer activity notice, snapshot/restore and data-minimisation review.

Exit criteria: all 5B.1–5B.7 tasks verified; full Phase 5B gate green; docs, screenshots and progress complete; Phase 6 not started.

---

## Phase 5D — Animated book viewer

**Goal:** one shared, accessible, state-machine-driven book viewer used by editor preview, admin/template mode, share links and storefront flip-through.

**Status (2026-12-22):** Phase 5D is complete on `phase-5d/book-viewer` (based on `phase-5c/sizes-and-adaptation` at `9d96693` because `main` `7a0480a` does not contain Phase 5B/5C). Phase 6 is not started.

Tasks
- [x] 5D.1 **Shared viewer states and transitions.** Front-closed, `SPREAD(0..n-1)`, back-closed; cover opens left; spreads/back cover pivot around the centre; reverse mirrors; interruptible retargeting; reduced-motion/instant crossfades; all motion/visual constants in `book-viewer/config.ts`.
- [x] 5D.2 **Catalog geometry and binding details.** Hard/layflat/wire-o and size/orientation fitting; closed front/back cover centring (`-w/2`/`+w/2`); back-cover opens/closes around the centre; rigid gradient/shadow overlays; non-mirrored back faces; hardcover grooves on covers, layflat seam, wire-o coil; token-based light stage.
- [x] 5D.3 **Reuse existing rendering.** `SpreadScene`/`SpreadView` shared with editor overview/admin; keeps dpi/resolution cap, trim clipping and Latin/Amharic fonts; dynamic code-split loading from editor, admin template editor, shared book and storefront previews without adding viewer JS/CSS to initial route chunks.
- [x] 5D.4 **Navigation and input.** Previous/label/next bar, keyboard Left/Right/PageUp/PageDown/Home/End/Space, edge-click, pointer drag 35%/velocity snap-back, touch swipe, cover/back drag, fullscreen, page-jump popover with thumbnails, close/Escape, pinch/double-tap zoom/pan via `canvas-pan.ts`, one-time narrow-portrait rotate hint.
- [x] 5D.5 **Loading, cache and errors.** Skeleton and slow-page spinner; ±2 preload window with bounded LRU cache/eviction; refresh-once then Retry, evict failed URL and editor project refetch.
- [x] 5D.6 **Accessibility.** Labelled modal dialog, polite live region, real buttons, focus trap/restore, AA contrast, screen-reader page list, keyboard-only flow and axe checks; jump popover focus scope and accessible names.
- [x] 5D.7 **Pure tested modules and spike/ADR.** Unit coverage for state machine, geometry, shadows, drag and cache; CSS 3D vs Canvas 2D/WebGL spike and ADR 0032; visual/motion constants in config.
- [x] 5D.8 **Verification and evidence.** Playwright desktop/tablet/390px touch covering navigation, interruption, offsets, reduced motion, fullscreen, jump, non-blank pages, error retry, bindings/orientations, 60-page book, template/share; visual snapshots for hardcover/layflat/wire-o × 20×20/8×10 × front/first/middle/last/back; frame traces; axe; keyboard; docs, progress, screenshots/video in `docs/screenshots/book-viewer/`.

Exit criteria: all 5D tasks verified; full unit/typecheck/lint/format/build and Phase 5D gate green; docs, ADR 0032, progress and screenshots complete; Phase 6 not started.

---

## Phase 6 — Smart creation (AI service)

Tasks
- 6.1 AI service contract (OpenAPI/JSON Schema), job lifecycle, auth between services, timeouts, observability.
- 6.2 Embeddings (open_clip) with caching + batch inference; model versioning and offline weights.
- 6.3 Dedupe & quality ranking (pHash + embedding similarity, blur/exposure, faces, optional aesthetic score).
- 6.4 Temporal + semantic clustering → sections; zero-shot section labels.
- 6.5 Layout solver (constraint scoring + beam search), face-safe saliency crops, hero selection, cover composition, deterministic seeds.
- 6.6 Text suggestions (title/subtitle/captions) from templates + metadata; optional LLM suggestions behind feature flag with consent.
- 6.7 Deterministic non-AI fallback path.
- 6.8 Wire into UI: progress screen, results opening in editor, “Regenerate” (new seed), “Undo smart creation”, feedback prompt.
- 6.9 Evaluation harness + fixture photo sets + metrics report in CI (non-blocking) and golden tests for the solver.
- 6.10 Performance: 100 photos ≤ 90 s on 4 vCPU CPU; memory limits; concurrency/backpressure; cost controls.

Exit criteria: 40–100 photo sets yield complete, reasonable drafts with 0 face-crop violations on fixtures; fallback works when the AI service is down.

---

## Phase 7 — Rendering & print-ready output

Tasks
- 7.1 **Spike + ADR**: PDF approach (Chromium vs SVG/pdf-lib); fidelity/speed test.
- 7.2 Renderer: Document → interior PDF (per binding: spreads for lay-flat, imposed signatures for perfect-bound/saddle-stitch, single pages for wire-o) and cover-wrap PDF with computed spine, bleed, optional crop marks; fonts embedded; images from originals with adjustments applied (libvips) at ≥ 300 dpi where available; sRGB profile embedded.
- 7.3 Preview/proof renderer: watermarked low-res page images for the proof reader.
- 7.4 Render job queue, retries, caching by document revision hash, storage of outputs, admin download links (signed).
- 7.5 Parity tests: preview vs render golden comparisons; PDF validators (page size, bleed, fonts embedded, image resolution report).
- 7.6 Print specification sheet (JSON + PDF) generated per order: size, binding, paper, page count, spine width, cover type, issues found.

Exit criteria: for sample documents of every binding, output PDFs open correctly, dimensions match specs to ±0.1 mm, and pass automated validators.

---

## Phase 8 — Pricing, cart, checkout & payments

Tasks
- 8.1 `packages/pricing` quote engine (spec §9.5) + admin-editable rules; table-driven tests incl. edge cases.
- 8.2 Live price in editor + “free shipping” meter; quote snapshots.
- 8.3 Cart, addresses, shipping zones/rates, tax settings, promo/gift codes, gift options (recipient note, ship-to).
- 8.4 `PaymentProvider` abstraction + **`ManualPaymentProvider` only** (owner collects payments offline; see ADR 0004), 75% deposit then 25% balance flow, admin-recorded receipts (amount, method, reference, note), idempotency and audit log. Provider webhooks and refunds are backlog items until a provider is chosen.
- 8.5 Order domain & status machine (spec §12), audit log, transactional emails (confirmation, proof ready, balance due, shipped).
- 8.6 Order creation freezes an immutable document snapshot + triggers render job.
- 8.7 Tests: state-machine tests, webhook replay/idempotency tests, e2e checkout with mock provider, failure paths (payment failed, abandoned).

Exit criteria: a customer can order from the editor and pay the deposit; orders and snapshots stored; emails sent.

---

## Phase 9 — Proofing & admin back office

Tasks
- 9.1 Proof workflow: generate/upload proof, tokenised proof link, page-by-page reader with per-page comments, revision rounds limit, approve button locking version, colour-disclaimer note.
- 9.2 Admin app (RBAC): orders list/detail, status transitions, customer/project access for designers, download print files + spec sheet, comment resolution, refunds, notes.
- 9.3 Catalog admin: groups/series/templates CRUD, template builder (layouts, themes, sections), asset upload with licence field.
- 9.4 Pricing admin: price lists, binding/size rules, shipping, promo codes, delivery-date buffer config.
- 9.5 Site content admin: FAQ, About, socials, legal pages.
- 9.6 Production dashboard: queue by status, due dates (queue time + buffer), capacity settings.
- 9.7 Tests: e2e proof loop (comment → revise → approve), authorization tests, audit log verification.

Exit criteria: the studio can run the full order lifecycle without developer help.

---

## Phase 10 — Hardening & launch

Tasks
- 10.1 Security review against OWASP ASVS L2 checklist; pen-test-style tests (IDOR, upload abuse, auth bypass); dependency and container scans; secrets rotation guide.
- 10.2 Privacy/compliance: consent, data export/delete flows, retention jobs, privacy policy + terms (owner/legal to approve), photo takedown procedure.
- 10.3 Performance: load tests (k6) on browse/upload/editor save/render; DB indexes/EXPLAIN review; CDN caching; image budgets; fix findings.
- 10.4 Reliability: backups + restore drill, queue failure drills, graceful degradation (AI/payment down), rate-limit tuning, SLOs + alerts, status page.
- 10.5 Observability dashboards (funnels, queue depth, errors), runbooks in `docs/runbooks/`.
- 10.6 Infra as code for prod/staging, preview environments, blue/green or rolling deploy, DB migration strategy (expand/contract), rollback procedure.
- 10.7 Cross-browser/device QA matrix; accessibility audit; Amharic/Unicode text rendering test; print test (physically print sample PDFs and confirm dimensions/colour).
- 10.8 Launch checklist, final docs, handover guide, `CHANGELOG`/release tag v1.0.0.

Exit criteria: all checklist items verified; load test targets met; restore drill successful; owner sign-off.

---

## Global quality checklist (re-verify each phase)

- Types strict · lint clean · tests green · coverage thresholds · no TODO without issue link
- Accessible · responsive · performance budgets met
- Validation at boundaries · authz on every route · no secrets in repo
- Logs/metrics/traces for new flows · errors surfaced with recovery paths
- Migrations safe · seed reproducible · docs and progress updated
