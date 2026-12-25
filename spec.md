# PhotoBook Platform — Product & Technical Specification (spec.md)

Status: v1.0 · Audience: the coding agent and human reviewers · This file is the source of truth for WHAT to build. `plan.md` says in WHAT ORDER. `progress.md` records what has been done.

> Working name: `PROJECT_NAME` (placeholder, configurable via env/config; never hard-code the brand).
> Originality rule: the editor is *functionally inspired* by common web photobook editors, but all UI, copy, icons, templates, stickers, fonts and images must be original or properly licensed (open licences such as OFL fonts, CC0 / own-made assets). Do not copy any competitor's branding, assets, code or layout pixel-for-pixel.

---

## 1. Product overview

A production web platform that lets individuals and photographers design print-ready photo books online.

1. **Storefront** — an aesthetic, mobile-first site showing curated series/templates (travel, romance, gifts, family, wedding, etc.) with filters.
2. **Project creation** — a user picks a template (or *Custom*), uploads photos (minimum 20, incremental), then chooses **Manual** or **Smart creation** (AI-assisted starting layout).
3. **Editor** — a browser workspace to arrange photos, text, shapes, stickers, backgrounds, adjust images, and edit cover and spreads.
4. **Commerce** — quote, cart, 75% deposit, proof approval, balance, shipping.
5. **Back office** — admin for templates, pricing, orders, proofs.
6. **Production output** — print-ready PDFs (interior + cover wrap) generated server-side from the same document JSON.

The business prints and binds books itself (lay-flat, perfect-bound/hardcover, wire-o). The software must model these binding rules (see §9).

---

## 2. Scope & phasing summary

| In scope (v1) | Out of scope (v1, design so it can be added) |
|---|---|
| Storefront, FAQ, About, footer socials | Native mobile apps |
| Accounts (email magic link + Google) and guest sessions | Real-time multi-user co-editing |
| Upload flow, image pipeline, editor, Smart creation | Video/animation, AR |
| Quote, cart, checkout (pluggable provider), deposit/balance | Marketplace for third-party templates |
| Proofing with per-page comments, admin back office | Multi-language UI (i18n-ready, English only at launch) |
| Print-ready PDF output | Automatic printer/RIP integration |

---

## 3. Users & roles

- **Guest** — browse, start a project (anonymous session, ability to claim it by signing up).
- **Customer** — saved projects, orders, proofs.
- **Designer** (internal) — can open any customer project, edit, upload/replace proofs.
- **Admin** — catalog, pricing, orders, users, settings.
- Enforce with RBAC; every API route declares required role; deny by default.

---

## 4. Storefront (public website)

### 4.1 Pages & navigation
- Top nav: **Home · FAQ · About** (+ account/avatar, “Start designing” CTA). Mobile: hamburger / bottom sheet.
- **Home**: hero → “how it works” (3–4 steps) → filter bar + template grid → highlights (bindings, quality) → footer.
- **Template card** → opens a detail view (route `/templates/[slug]`, also usable as modal from grid): preview images, description, available sizes/bindings, starting price, **“Start my design”** button.
- **FAQ**: accordion list, content from CMS/data file, `FAQPage` JSON-LD.
- **About**: team, vision, story. Content from data file / CMS.
- **Footer**: social links (TikTok, Instagram, Facebook, WhatsApp, Telegram, YouTube, Pinterest, extensible), nav links (Home, FAQ, About), legal links (Privacy, Terms, Cookies), contact. All social URLs come from config, hidden if empty.
- 404/500 pages, loading skeletons, empty states.

### 4.2 Catalog model: series, templates, filters
Templates carry **multiple tags/groups**; filtering is by group (many-to-many). Default filter is **All**.

**Series (templates families)**
1. A Year in My Life
2. Baby (month-by-month, year-by-year variants)
3. Travel by Country (Italy, France, … data-driven, easy to add countries)
4. Romance (dates, events, outings)
5. Gift series
6. Honeymoon
7. National Parks
8. World Heritage
9. City Breaks
10. Seasons (summer, autumn, winter, spring)
11. Moments (anything to cherish)
12. Family
13. Wedding
14. **Custom** (blank, no preset structure — always present)

**Filter groups (chips on Home)**
- **All** (default)
- **Travel** → Travel by Country, National Parks, World Heritage, City Breaks
- **Romance** → Romance, Wedding, Honeymoon
- **Gifts** → sub-filters: For me · For him · For her · For mom/dad · For bestie · For sis · For bro · For baby
- **Family** → Family, Baby
- **Life & Moments** → A Year in My Life, Moments, Seasons
- Admin can create/rename groups; a template can belong to several groups (e.g., Wedding belongs to Romance and Family).
- Filter state is reflected in URL query (`?group=travel&sub=italy`), shareable, SSR-rendered for SEO, instant client-side transitions.
- Search box (optional v1.1) over title/tags.

### 4.3 Look & feel
- Aesthetic, editorial, warm; generous whitespace; large imagery; soft motion (respect `prefers-reduced-motion`).
- Design tokens (colour, type scale, spacing, radius, shadow) in one package; light theme at launch, dark-mode ready.
- Breakpoints: 360 / 640 / 1024 / 1280 / 1536. Mobile-first. Touch targets ≥ 44px.
- Images: responsive `srcset`, AVIF/WebP, blur placeholders, lazy loading.
- Performance budget: LCP < 2.5 s on mid-range phone/4G, CLS < 0.1, INP < 200 ms, initial JS < 170 KB gz on Home.
- Accessibility: WCAG 2.2 AA, keyboard navigable, visible focus, semantic landmarks, alt text, colour contrast.
- SEO: SSR/ISR, `sitemap.xml`, `robots.txt`, canonical URLs, OpenGraph/Twitter cards, structured data (`Product`, `FAQPage`, `Organization`).

---

## 5. Project creation flow

1. Click **Start my design** (from card/detail or Custom). Create a `Project` (status `draft`) tied to user or guest session. Persist selection: template, size, binding, cover type (editable later).
2. **Upload step**
   - Minimum **20 photos**. Upload may be **incremental**: after each batch show thumbnails of what was submitted and a counter, e.g. “5 of 20 added — add 15 more”. Continue enabled only when ≥ 20 ready.
   - Drag & drop, file picker, camera roll on mobile; multi-select; paste.
   - Accepted: JPEG, PNG, HEIC/HEIF, WebP, (TIFF optional). Max 50 MB/file, max 600 photos/project (configurable).
   - Direct-to-storage resumable upload (S3 multipart or tus) with per-file progress, retry, cancel, pause on offline.
   - Each file goes through the **image pipeline** (§7) and shows states: uploading → processing → ready / warning / failed (with reason).
   - Warnings: low resolution for chosen size (see §9.4), too small, corrupt, duplicate (perceptual hash), screenshot/very low quality.
   - Remove/replace photos; reorder not needed here.
3. **Choose mode**
   - **Manual** → open editor with template pages empty/filled by simple default (photos in tray, template structure present).
   - **Smart creation** → run the AI pipeline (§8), show progress, then open editor with a complete first draft. Always editable; “Regenerate” and “Undo smart creation” available.
4. Resume: drafts are saved; “My projects” lists them with thumbnails, last edited, completion.

Draft retention: guest drafts 30 days; user drafts until deleted; abandoned uploads cleaned by scheduled job.

---

## 6. Editor workspace

Layout (desktop/tablet landscape), modelled on common photobook editors:

```
┌ Top bar: back · undo · redo · history · project settings · price progress · save · preview · ORDER ┐
├ Left rail (tabs)          ├ Canvas (spread/page view, zoom)              ┤
│ images · templates ·      │  floating tool column: text · photo · QR ·   │
│ layouts · backgrounds ·   │  layout · rectangle · ellipse                │
│ stickers                  │                                              │
│ (panel content)           │                                              │
├ Bottom: one-page / all-pages toggle · prev/next page · zoom · page strip (cover, 1, 2-3, …) · add/duplicate/remove ┤
```

### 6.1 Left rail tabs
- **Images**: photo tray; “add more photos”; **Smart creation** button (re-run / run); sort (earliest added, date taken, name); “hide used”; thumb size slider; used counter (“29 used / 29 all”); delete from project (warn if used); badge showing times used.
- **Templates**: whole-book style templates (theme packages) — applying changes layouts/backgrounds/fonts/colours with a confirmation and undo.
- **Layouts**: grouped lists — design for *both pages / back cover / front cover*; *one-page layouts*; *spread layouts*; filtered by photo count and orientation; click applies to the current page/spread keeping assigned photos where possible. Feedback widget (“Are these layouts useful?” rating) stored for analytics.
- **Backgrounds**: colour swatches (palette + custom colour picker + favourites), patterns, textures, “edit background” (colour/opacity/scale).
- **Stickers**: categorised (original licensed set), search, drag onto page; recolourable SVG where possible.

### 6.2 Canvas
- Shows the current spread (two pages) or single page; cover view shows **back cover | spine | front cover** as one wrap with spine width derived from page count and binding.
- Non-editable pages (e.g. end papers) displayed with a clear message.
- Guides: bleed area, safe margin, spine, centre fold; toggle. Snap lines, smart guides, grid, rulers optional.
- Elements: **Photo frames, Text, Shapes (rectangle, ellipse, lines), Stickers, QR code, Background**.
- Interactions: select, multi-select, move, resize (aspect lock for photos), rotate, z-order, align/distribute, lock, duplicate, delete, group (v1.1), copy/paste across pages, drag photo from tray into frame, drag to swap photos between frames, double-click to enter crop/pan/zoom inside frame.
- Keyboard shortcuts (documented in a help dialog) and full touch gestures (pinch zoom, two-finger pan, long-press menu).
- Floating contextual toolbar for selected element.

### 6.3 Text
- Font family (curated open-licence set, self-hosted), size, weight, italic, colour, alignment, line-height, letter-spacing, opacity, shadow (optional), auto-fit option, vertical alignment.
- Text styles/presets from the theme (title, subtitle, caption, body).
- Spine text for the cover. Character limit per field where required (spine).
- Emoji/Unicode and RTL/Ethiopic (Ge'ez) scripts must render correctly: include fallback fonts and test with Amharic samples.

### 6.4 Image adjustments (non-destructive)
Per photo frame: crop/pan/zoom, rotate/flip, brightness, contrast, saturation, warmth (temperature), tint, highlights, shadows, sharpness, vignette, black & white, plus **filter presets**. Auto-enhance button. Reset. Original always preserved; adjustments are stored as parameters (see §10). Preview on canvas via WebGL/GPU filters; final output uses the same parameter math server-side (libvips). **Parity requirement:** golden-image tests keep preview and render within a defined tolerance (ΔE ≤ 3 average).

### 6.5 Pages management
- Page strip with thumbnails; add pages (always in valid increments for the binding, e.g. spreads for lay-flat, multiples of 4 for saddle-stitch), duplicate, remove, drag to reorder spreads.
- Min/max pages per binding enforced; price updates live; warning if below minimum.
- “All pages” overview mode.

### 6.6 History, save, preview
- Undo/redo (≥ 100 steps), **history** panel (list of named steps, jump back), **autosave** (debounced, offline-tolerant queue, conflict detection with version numbers), manual **Save**, save status indicator.
- **Preview**: flip-book style realistic preview (page curl optional), full-screen, share read-only link (optional).
- **Pre-flight check** before ordering: empty frames, low-DPI photos, text outside safe area, missing cover text, empty pages, duplicate photos; each issue clickable to jump.
- Price + “free shipping” progress meter and **Order** button in top bar (price from the quote engine).

### 6.7 Mobile editor
Phones get a simplified editor: bottom sheets for tabs, page strip as horizontal carousel, tap-to-select with toolbar, pinch zoom. Complex tools (rulers, multi-select, align) may be hidden. Must remain fully usable for the core path: upload → smart creation → tweak text/photos → order.

---

## 7. Image pipeline

On upload complete (event) a background job:
1. Verify file type by magic bytes (not extension); reject executables/odd types; size limits.
2. Strip nothing from the **original**; store it immutably (`originals/`).
3. Extract metadata: dimensions, orientation, EXIF date/GPS (GPS kept private, never shown without consent), camera, colour profile.
4. Normalise orientation; convert HEIC → JPEG working copy; convert colour to **sRGB** working copy (keep original profile reference).
5. Generate derivatives: `thumb` 320 px, `preview` 1600 px (WebP/AVIF), `edit` 3000 px max (JPEG/WebP) for the canvas; originals only used for final render.
6. Compute: perceptual hash (pHash/dHash), blur score (Laplacian variance), exposure histogram stats, dominant colours, face boxes (for crop safety), saliency/subject box, effective DPI at each product size.
7. Compute AI **embedding** (see §8) lazily when Smart creation is requested (or eagerly in background).
8. Update photo record → `ready` and notify client (SSE/WebSocket/polling).
- Idempotent, retryable, with dead-letter queue, timeouts, concurrency limits, memory limits for huge images (use streaming libvips, `limitInputPixels`).
- Optional: antivirus scan (ClamAV) and content-safety classifier for illegal content; define policy and takedown procedure before launch.

---

## 8. Smart creation (AI-assisted first draft)

Goal: from N photos + template + chosen book size, produce a complete, good-looking first draft the user can freely edit. Use the **industry-standard approach**: embeddings + clustering + constraint-based template filling. **Do not** let an LLM output coordinates.

### 8.1 Pipeline stages
1. **Quality & dedupe**: drop/mark exact & near duplicates (pHash Hamming distance + embedding cosine), flag blurry/under-exposed; keep the best of each near-duplicate group (sharpness, faces open, aesthetic score).
2. **Embedding**: image embeddings with an open model (e.g. CLIP / SigLIP via `open_clip`, or DINOv2) in the Python AI service (CPU ok, GPU optional), batch inference, cached by photo hash.
3. **Temporal ordering**: sort by EXIF capture time; fall back to filename/upload order. Cluster by time gaps (e.g. Jenks / gap > threshold) → *events*.
4. **Semantic grouping**: within/between events cluster embeddings (HDBSCAN or agglomerative clustering with cosine distance), merge with temporal clusters using a combined distance. Name sections via zero-shot labels (CLIP text prompts: beach, city, food, portrait, landscape, group photo, night, etc.).
5. **Importance scoring**: per photo, a score from sharpness, faces (count/size/eyes-open/smile if available), aesthetic predictor (optional LAION-aesthetic style head), resolution; choose “hero” photos for full-bleed/cover/section openers.
6. **Layout selection (constraint solver)**: for each section choose templates from the layout library by photo count, orientation mix, hero count; score candidates (orientation match, crop loss, face-safe crop, variety/no repeats, rhythm — alternate dense/sparse pages); solve with greedy + beam search (or dynamic programming over sequence). Deterministic given a `seed`.
7. **Cropping**: compute crop rectangles per frame using saliency + face boxes (never cut through faces; respect min DPI).
8. **Cover & text**: pick cover photo/collage from top-scored hero photos; propose title/subtitle from template + metadata (place from reverse-geocoding only if the user opts in, date range from EXIF). Optional LLM (vision-capable API) for caption/title *suggestions only*, behind a feature flag with cost/rate limits and user consent; never required.
9. **Preset/adjustments (optional)**: apply a *single* look per book (consistency) chosen from template theme; per-photo auto-enhance only for exposure/white-balance normalisation.
10. Emit a **Document JSON** (§10) draft; store explanation metadata (`generatedBy`, `seed`, `version`) so results are reproducible and debuggable.

### 8.2 Service design
- Separate **Python service** (FastAPI) with a job interface; the Node API enqueues jobs; results are written back via the API or shared DB; progress events streamed to client.
- Model weights pinned & versioned, downloaded at build time, no runtime internet dependency; CPU baseline performance target: 100 photos ≤ 90 s end-to-end on 4 vCPU; GPU optional.
- Everything unit-tested with fixture photo sets; golden tests for layout solver; evaluation script reports metrics (cluster purity on labelled sets, % pages with face-crop violations = 0, fill rate).
- Fallback: if AI service fails/timeouts, run a **deterministic non-AI path** (time-ordered sequential fill) so the user always gets a draft.
- Privacy: photos never leave the infrastructure for embedding; any external API call (LLM) is opt-in, uses downscaled copies, and is documented in the privacy policy.

---

## 9. Print product rules (the domain model)

### 9.1 Sizes (configurable data)
20×20 cm, 8×10 in (portrait/landscape), A5, A4 portrait — each with trim size, bleed 3 mm, safe margin 5 mm (10 mm near the fold/gutter where binding requires). Max printable area on the studio’s A3+ printer limits spreads and cover wraps (a cover wrap must fit within the printer’s maximum paper size — validate in config).

### 9.2 Bindings (configurable data, each with rules)
| Binding | Page model | Rules (defaults, editable in admin) |
|---|---|---|
| **Lay-flat** | Printed as full-bleed spreads, single-sided, glued back-to-back | Spread-based; min spreads e.g. 10; pages in even counts; no important content in 5 mm of centre is *allowed* (spread is continuous) |
| **Perfect-bound / hardcover (classic)** | Pages as pairs, signature imposition for output | Min/max pages; gutter safe margin; spine width from page count × paper thickness |
| **Wire-O / spiral (everyday)** | Single pages | Hole margin safe area; max thickness |
| *Saddle-stitch (optional)* | Multiple of 4 pages | Max 40 pages |

### 9.3 Covers
Types: plain softcover, hard cover (printed photo wrap over board), cloth/linen with window or foil/emboss title. Cover canvas = back | spine | front + turn-in + bleed. **Spine width** = f(binding, page count, paper thickness, board thickness) from a rules table. Spine text allowed only above a minimum spine width.

### 9.4 DPI rules
Effective DPI = photo pixels / printed inches of the frame. ≥ 200 OK (green), 150–199 caution (amber), < 150 warning (red) — thresholds configurable. Show badge on the frame and in pre-flight.

### 9.5 Quote / pricing engine
Pure function: `quote(config) → { lineItems, subtotal, shipping, tax, total, deposit75, balance25 }` using a rules table (base by binding × size, per-page, cover type, extras like embossing/lamination, quantity discounts, shipping rules, free-shipping threshold, currency). Versioned price lists; quotes are immutable snapshots stored with the order. Validation errors for impossible combinations (e.g. lay-flat below minimum pages). Unit-tested heavily (table-driven). Payments are collected manually (offline): an admin records the 75% deposit and 25% balance receipts with amount, method, reference and note; no provider webhook or refund adapter exists yet (ADR 0004).

### 9.6 Theme / template concept
A **Theme** bundles: layout set, fonts, palette (with 2–3 user-selectable accent colours), background set, sticker set, default adjustment look, cover style. A **Template** = Theme + a *series structure* (e.g. “Baby month-by-month” = 12 sections with preset captions “Month 1…12”; “Travel: Italy” = suggested sections “Rome, Florence, …” and starter text) + default product config + marketing images.

---

## 10. Document model (core of the system)

One versioned JSON schema (shared TS package with Zod; JSON Schema exported for the Python service). The editor, Smart creation, proofs and the PDF renderer all consume the same document.

```ts
Document {
  schemaVersion: number
  id, projectId, revision: number
  product: { size, binding, coverType, pageCount, paper, bleedMm, safeMm }
  theme: { id, accentColors: string[2..3], fontPairing }
  cover: Spread        // back | spine | front
  spreads: Spread[]    // interior; pages derive from spreads
  assets: { photoId → { originalKey, editKey, w, h, dpi, exif? } }
}
Spread { id, pages: 1|2, background, elements: Element[], locked?: boolean }
Element =
  | PhotoFrame { id, x,y,w,h,rotation, photoId?, crop{x,y,w,h,zoom}, adjustments, border, shadow, z, locked }
  | Text { ..., content (rich-text spans), style }
  | Shape { rectangle|ellipse|line, fill, stroke, radius }
  | Sticker { assetId, tint? }
  | QRCode { url, fg, bg }
```
- Units: millimetres in document space (float); the canvas converts to pixels. Origin top-left of the spread.
- Edits are **commands** producing immutable patches (Immer / JSON-Patch); the same patch stream powers undo/redo, history, autosave deltas, and audit.
- Persist: `documents` table stores latest JSON + `revision`; `document_versions` store snapshots (on approve/order and every N saves). Optimistic concurrency (`If-Match: revision`), 409 on conflict.
- Migration functions for `schemaVersion` upgrades, tested with fixtures.
- Orders reference an **immutable snapshot** of the document.

---

## 11. System architecture

```
Browser (Next.js app + editor SPA bundle)
   │ HTTPS
   ▼
CDN / Edge ── Next.js (SSR/ISR storefront, auth pages)
   │
   ▼
API (Node.js + TypeScript, Fastify or NestJS) ── PostgreSQL
   │                 │
   │                 ├── Valkey (Redis-compatible cache, rate-limit, BullMQ queues)
   │                 └── S3-compatible object storage (originals, derivatives, PDFs)
   ├── Worker (Node): image pipeline, PDF render, emails, cleanup
   └── AI service (Python FastAPI): embeddings, clustering, layout solve
Observability: OpenTelemetry → logs/metrics/traces, Sentry
```

### 11.1 Technology choices (use unless a documented ADR changes them)
- **Monorepo**: pnpm workspaces + Turborepo. TypeScript strict everywhere (Node ≥ 20 LTS).
- **Web**: Next.js (App Router) + React + Tailwind CSS + Radix primitives (accessible UI) + Zustand/Immer for editor state + TanStack Query for server state.
- **Editor canvas**: Konva (react-konva) as the 2D scene graph for transforms/hit-testing/touch; WebGL filter path for adjustments (or Konva filters with GPU fallback). Evaluate in Phase 4 spike; record ADR.
- **API**: Fastify (or NestJS) with Zod validation, OpenAPI generated from schemas, typed client generation.
- **DB**: PostgreSQL 16 + Drizzle ORM (or Prisma) with versioned SQL migrations; UUIDv7 ids; `created_at/updated_at`; soft-delete where needed.
- **Queue**: BullMQ on Valkey (Redis-compatible). **Storage**: S3 API (Cloudflare R2 / AWS S3 in prod, MinIO locally), presigned multipart upload, private buckets, signed short-lived URLs via CDN. MinIO is local-only and must never be used in production.
- **Auth**: Auth.js (email magic-link + Google OAuth), secure cookies, session rotation; guest sessions with claim-on-signup. 2FA for admin.
- **Image ops**: `sharp`/libvips in workers; `heic-convert`/libheif; `exifr` for EXIF.
- **PDF rendering**: server-side via headless Chromium (Playwright) rendering HTML/CSS generated from the Document JSON at exact mm dimensions, with images at 300 dpi; or SVG→PDF (`pdf-lib`/`pdfkit`) — decide by spike in Phase 7, record ADR. Output: interior PDF (spreads or imposed signatures per binding), cover-wrap PDF, with bleed, crop marks optional, embedded sRGB profile, fonts embedded.
- **AI service**: Python 3.11, FastAPI, PyTorch (CPU build default), `open_clip`, `hdbscan`/scikit-learn, OpenCV, `mediapipe` or InsightFace/YuNet for faces; models pinned and versioned.
- **Payments**: abstraction `PaymentProvider` (create intent/session, webhooks, refunds). The only adapter for now is `ManualPaymentProvider`: payments are collected offline and an authorised admin records 75% deposit and 25% balance receipts with amount, method, reference and note (ADR 0004). Webhook signature verification, refunds and a card/mobile-money adapter are backlog items. Never trust the client for amounts; use idempotency keys.
- **Email**: provider abstraction with a Mailpit/SMTP adapter for local development and **Resend** for production (ADR 0003); templated transactional emails (react-email / MJML). SPF/DKIM/DMARC for `luma.com.et` are documented for operations.
- **Infra**: Docker for every service; `docker-compose` for local dev (Postgres, Valkey, MinIO, Mailpit, AI service); IaC (Terraform or equivalent) for prod; environments: local, preview (per PR), staging, production. Compute hosting is deferred to Phase 10 (ADR 0005); Cloudflare is assumed for DNS/CDN/R2.
- **CI/CD**: GitHub Actions: lint, typecheck, unit, integration, e2e (Playwright), build images, security scan (npm audit/Trivy/CodeQL), migrations check, deploy with manual promotion to prod.

### 11.2 Repository layout
```
/apps/web            Next.js storefront + editor
/apps/api            HTTP API
/apps/worker         background jobs
/services/ai         Python AI service
/packages/document   Document schema, commands, migrations (shared)
/packages/layout     Layout/template model + (TS) solver utils
/packages/pricing    Quote engine (pure)
/packages/ui         Design system components + tokens
/packages/config     eslint, tsconfig, tailwind presets
/infra               docker, terraform, k8s/compose manifests
/docs                adr/, runbooks/, api/, progress.md
/content             seed data: series, templates, FAQ, about, socials
```

---

## 12. Data model (PostgreSQL, main tables)

`users`, `sessions`, `guest_sessions`, `roles` · `catalog_groups`, `series`, `templates`, `template_groups` (m:n), `themes`, `layouts` (library), `backgrounds`, `stickers`, `fonts` · `price_lists`, `price_rules`, `shipping_rules`, `promo_codes` · `projects`, `photos`, `photo_derivatives`, `documents`, `document_versions`, `smart_jobs` · `carts`, `orders`, `order_items`, `quotes`, `payments`, `manual_payment_receipts`, `shipments` · `proofs`, `proof_comments`, `approvals` · `render_jobs`, `files` · `audit_log`, `feature_flags`, `consents`, `deletion_requests` · `site_settings` (social links, contact, FAQs, about).

Indexes on FK and common filters; constraints (CHECKs) for states; enums for statuses.

**Order status machine (implemented in Phase 8 Stage B; see ADR 0036):**
`awaiting_payment`, `payment_received`, `in_progress`, `ready`, `completed`, `cancelled`.
Allowed transitions: `awaiting_payment → payment_received | cancelled`;
`payment_received → in_progress | cancelled` (reason required for cancel);
`in_progress → ready | payment_received | cancelled` (reason required for payment_received/cancelled);
`ready → completed | in_progress` (reason required for in_progress).
`completed` and `cancelled` are terminal except an explicit admin reopen with a reason.
Every transition is enforced in the `@photobook/orders` domain service, guarded by admin role + 2FA/step-up + same-origin + optimistic revision, and logged in `order_status_events` and `audit_log`. Optional production stages are `Design check`, `Printing`, `Binding`, `Finishing`.
Orders use `orders`, `order_snapshots` (immutable trigger), `order_status_events`, `order_payments` (no-delete trigger, void-only), `order_payment_reports`; `projects.order_lock_id` locks the source project while an active order exists. Snapshots hold the full document/product/quote/acknowledgement data; order codes are `PREFIX-XXXX-XXXX-C` (ADR 0034). Payments are manual records in integer santim with derived unpaid/partially_paid/paid states and refund rows (ADR 0036). Public tracking is code + phone with anti-enumeration and rate limits (ADR 0037). PDF/print-file export is not exposed to customers.

---

## 13. API (REST, versioned `/v1`, OpenAPI)

Public: `GET /catalog/groups|series|templates(?group=)`, `GET /templates/:slug`, `GET /content/faq|about|settings`.
Projects: `POST /projects`, `GET /projects/:id`, `PATCH /projects/:id`, `DELETE`.
Uploads: `POST /projects/:id/uploads` (init, returns presigned multipart), `POST .../complete`, `GET /projects/:id/photos`, `DELETE /photos/:id`; events via SSE `/projects/:id/events`.
Smart: `POST /projects/:id/smart` → job; `GET /smart-jobs/:id`.
Document: `GET/PUT /projects/:id/document` (If-Match), `GET /projects/:id/versions`, `POST /projects/:id/preflight`.
Commerce: `POST /quotes`, cart + checkout endpoints, `POST /webhooks/payments/:provider`.
Proof: `GET /proofs/:token`, `POST /proofs/:id/comments`, `POST /proofs/:id/approve`.
Admin: CRUD for catalog/pricing/orders/proofs; render job triggers; downloads of print files.
Conventions: JSON, RFC 7807 problem details, cursor pagination, idempotency keys on POST that create money/side effects, rate limits per IP/user, request IDs.

---

## 14. Non-functional requirements

- **Security**: OWASP ASVS L2 as target; input validation (Zod) at every boundary; output encoding; CSP, HSTS, secure cookies (`HttpOnly`, `SameSite`), CSRF protection, CORS allow-list; presigned URLs scoped to key/size/type/expiry; no public buckets; secrets in a manager, never in git; dependency scanning; least-privilege IAM; audit log for admin actions; rate limiting and abuse protection on uploads/auth; SSRF protection for any URL fetch (QR/links); file-type sniffing; image bomb protection.
- **Privacy & compliance**: Privacy policy, Terms, Cookie consent (only essential cookies by default), GDPR-style rights (export, delete account/photos), data retention schedule, photo deletion within N days after delivery (configurable) and on request, EXIF GPS handling, DPA-ready logging without PII. Age gating/children’s photos handled with care (no marketing use without consent).
- **Reliability**: stateless services, health/readiness probes, graceful shutdown, retries with backoff + jitter, DLQ, idempotent jobs, DB backups (PITR) + tested restore, object-storage versioning for finals, RPO ≤ 15 min, RTO ≤ 2 h.
- **Performance/scale** (v1 targets): 200 concurrent editors, 50 concurrent uploads, p95 API < 300 ms (non-upload), editor interaction 60 fps with 40 photos/spread view, document ≤ 5 MB JSON, autosave payload deltas.
- **Observability**: structured JSON logs with request/job IDs, OpenTelemetry traces, metrics (queue depth, job durations, error rates, conversion funnel), Sentry for web/api/worker, uptime checks, alerting on SLOs.
- **Accessibility & i18n**: AA; strings externalised (next-intl) even if English only; date/number/currency via `Intl`.
- **Browser support**: last 2 versions of Chrome, Edge, Firefox, Safari (iOS 16+), Samsung Internet.
- **Quality**: TypeScript strict, ESLint + Prettier, commit lint (Conventional Commits), ≥ 80% coverage on `packages/*` and domain services, contract tests, Playwright e2e for critical paths, visual regression on storefront and PDF render, load tests (k6) before launch, chaos-light tests for queue failure.
- **Documentation**: ADRs for each significant decision, runbooks, OpenAPI, README per package, `.env.example`, onboarding in ≤ 15 minutes.

---

## 15. Content & configuration (data-driven)

All marketing/catalog content lives in `/content` (seed) and then in DB/admin: series, groups, templates, FAQs, About text, social links, legal pages, prices. No content hard-coded in components. Feature flags for: smart creation, LLM suggestions, preview flipbook, promo codes, guest checkout.

---

## 16. Things the owner may not have considered (included in scope)

Autosave & draft recovery · guest-to-account claim · photo privacy/retention · print safety (DPI, bleed, safe area, spine) · binding-specific rules · cover wrap + spine calc · pre-flight checks · proof workflow with comments & approval lock · 75% deposit / 25% balance · shipping zones & tax settings · promo/gift codes · gift flow (recipient message, gift wrap, deliver to another address) · order status emails · admin back office & designer access to customer projects · template builder for the admin · analytics (privacy-friendly) & funnel tracking · abuse & content moderation policy · font and sticker licensing · colour-management note (screen ≠ print) shown at proof · backup/restore · rate limits · cookie consent · SEO · accessibility · performance budgets · error monitoring · CI/CD · load testing · runbooks.

---

## 17. Definition of Done (applies to every task)

1. Meets the acceptance criteria in `plan.md` for that task.
2. Types strict, lint clean, no `any` without justification.
3. Unit tests for logic; integration tests for API/DB; e2e for user flows touched.
4. Accessibility checked (axe + keyboard) for UI work; responsive at all breakpoints.
5. Security considered (validation, authz, no secrets); migrations reversible/safe.
6. Docs updated (README/ADR/OpenAPI); `.env.example` updated.
7. Observability added (logs/metrics) for new flows.
8. `progress.md` updated (see plan.md rules).
