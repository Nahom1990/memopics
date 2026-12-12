# Template specification

Status: implemented in Phase 5B · Last updated 2026-12-12

This document is the implementation contract for the catalog template model,
versioning, authoring rules and publishing. The customer editor and the admin
template editor share one document schema (`packages/document`).

## 1. Template record

A template is a storefront product. It owns metadata, taxonomy, licensed asset
links and an ordered list of immutable versions.

| Field                  | Type          | Rules                                                                                  |
| ---------------------- | ------------- | -------------------------------------------------------------------------------------- |
| `key`                  | text          | Stable internal key; admin-created keys use `template.admin.<slug>`.                   |
| `slug`                 | text          | Unique, lowercase, URL-safe. Changing it revalidates the old and new storefront paths. |
| `name`                 | text          | 1–120 characters.                                                                      |
| `description`          | text nullable | Storefront copy, max 2,000 characters.                                                 |
| `coverImageUrl`        | text          | Required image URL for cards and metadata.                                             |
| `priceFromMinor`       | integer       | Minor currency units, `>= 0`.                                                          |
| `currency`             | char(3)       | Defaults to `ETB`.                                                                     |
| `status`               | enum          | `draft`, `published`, `unpublished`, `archived`.                                       |
| `featured`             | boolean       | Admin-only. Drives featured placements.                                                |
| `tags`                 | text[]        | Customer-facing filter/search tags.                                                    |
| `gallery`              | text[]        | Storefront gallery image URLs.                                                         |
| `availableSizes`       | text[]        | Human-readable supported sizes.                                                        |
| `availableBindings`    | text[]        | Human-readable supported bindings.                                                     |
| `minPages`, `maxPages` | integer       | `4 <= min <= max <= 400`; preflight also checks binding rules.                         |
| `translationKey`       | text nullable | Locale catalogue key; copy remains translation-ready.                                  |
| `assetIds`             | uuid[]        | Licensed assets used by the template. Publishing blocks public-use/licence gaps.       |
| `metadata`             | JSONB         | Review status, starter kind, import markers and other non-indexed data.                |

`series_id` and `theme_id` are foreign keys. Catalog groups are many-to-many
through `template_groups`.

### Status model

| Status        | Public storefront | New projects | Allowed transitions                           |
| ------------- | ----------------- | ------------ | --------------------------------------------- |
| `draft`       | No                | No           | publish when a draft version exists; archive. |
| `published`   | Yes               | Yes          | unpublish, archive.                           |
| `unpublished` | No                | No           | restore to draft/published, archive.          |
| `archived`    | No                | No           | restore to draft.                             |

Unpublishing keeps the published version row and its history. Archiving also
keeps versions and existing customer projects. Hard delete is soft: it marks
`deleted_at` and refuses when projects still use the template; otherwise the
template is archived. No customer data is removed.

## 2. Versions

Layout is stored as a `template_versions` row containing a complete
`PhotoBookDocument`.

- At most **one draft** and **one published** version exist per template.
- Older published versions are archived when a new version publishes.
- Published versions are immutable. Rollback copies an old version into a new
  published version; it never mutates the old row or customer books.
- A project stores `template_id` and `template_version_id` at creation. Later
  template publishes never rewrite an existing project.
- The storefront preview and flip-through read the published version only. Draft
  documents are never returned by public endpoints.
- Saving a draft after publish creates version `n + 1` as `draft`.
- Publishing consumes the draft: the draft row becomes `published`.
- The next save creates a fresh draft from the published document.

Version rows record `created_by`, `published_by`, `created_at`, `updated_at`,
`published_at` and a change summary. Publish, rollback and visibility changes
are written to the audit log with a recent step-up check for admins.

## 3. Document slots

A template document uses the normal editor document schema. Template-only rules
are carried on elements and spreads.

### Photo slots

`PhotoFrameElement.templatePhotoSlot` supports:

| Field                            | Values                                   | Purpose                                                                 |
| -------------------------------- | ---------------------------------------- | ----------------------------------------------------------------------- |
| `orientation`                    | `any`, `portrait`, `landscape`, `square` | Preferred orientation; orientation mismatch falls back to aspect ratio. |
| `role`                           | `hero`, `standard`, `detail`             | Hero slots receive the highest-quality photos.                          |
| `priority`                       | 0–99                                     | Higher priority fills first; role contributes 100/50/20.                |
| `mayBeEmpty`                     | boolean                                  | Empty required slots are reported by preflight.                         |
| `samplePhotoId`, `sampleAssetId` | nullable                                 | Licensed sample imagery for previews and preflight DPI checks.          |

Every slot has a stable element id and optional customer-facing label.

### Text slots

`TextElement.templateTextSlot` supports:

| Field      | Rules                                                                    |
| ---------- | ------------------------------------------------------------------------ |
| `prompt`   | Customer-facing label, max 120 characters.                               |
| `maxChars` | Content limit, 1–2,000.                                                  |
| `field`    | `custom`, `title`, `subtitle`, `caption`, `date`, `date_range`, `place`. |
| `autoFit`  | Shrink text rather than overflow.                                        |

Dynamic placeholders may appear in content as `{{title}}`, `{{year}}`,
`{{date}}`, `{{date_range}}` or `{{place}}`. A field fills the whole element when
the content has no explicit placeholder. Placeholder replacement is one-shot per
fill; no placeholder survives into the customer document.

### Customer editability and locks

- `customerEditable = false` elements are decorative or fixed: customers cannot
  select, move, restyle or delete them.
- `locked = true` remains the editor's stronger lock used inside the admin
  editor; customer-editability is the template contract.
- Staff can edit any unlocked element. Customer edits are checked against the
  template before save.

### Spreads

Each spread carries `templateType`, `repeatable`, `minRepeats`, `maxRepeats`,
`optional` and `pages`.

- `templateType`: `interior`, `cover`, `title`, `hero`, `grid`, `caption`,
  `quote`, `closing`, `back_cover`, `custom`.
- Repeatable spreads may be duplicated by auto-fill up to `maxRepeats`.
- Optional spreads may be removed from the end when there are fewer photos.
- The cover is always present. End papers are non-editable.
- Page count must stay even for the applicable binding and within the template
  and product limits. Auto-fill recalculates the spine and page count after
  duplicating or removing spreads.

## 4. Themes

`document.theme` is part of the template document:

- 2–3 accent colours, exposed as accent slots so recolouring is one undoable
  command.
- Latin display/body font pairing plus an Ethiopic-capable font.
- Background colour/pattern and optional background set.
- Text-style overrides for title, subtitle, body and caption.
- Sticker set.
- Default photo look (`defaultLook`) applied to new slot placements.

Amharic text must use an Ethiopic-capable font. Validation checks the Ethiopic
font and sample Amharic copy when present. The admin theme panel edits palette,
fonts, background and default look; changes are undoable.

## 5. Licensed assets

`template_assets` is a URL-based registry with:

- name, kind (`sticker`, `background`, `sample_photo`, `logo`, `font`);
- public `http(s)` URL, MIME type, optional dimensions and size;
- licence, licence URL, attribution, tags;
- `publicUse` (whether the asset may appear in customer books), sanitisation
  state, usage count and active/archive flag.

Publishing blocks when a linked sample asset has no licence, is inactive, or is
marked non-public while used in the template. SVG assets are sanitised: scripts,
event handlers, external references and unsafe URLs are removed before
registration. Asset deletion refuses while templates still use the asset and
archives it instead. Admins retain the delete/archive action.

## 6. Validation and preflight

`validateTemplateDocument` reuses the print preflight engine and adds template
rules:

- at least one photo slot; slot labels unique enough for customer prompts;
- slot orientation/role/priority ranges; repeatable spread min/max sanity;
- cover wrap, safe area, bleed, page/binding rules and spine limit;
- text overflow and auto-fit guidance;
- sample assets: licence, public-use, resolution/DPI where dimensions are known;
- Ethiopic font pairing and Amharic glyph coverage;
- required empty slots and duplicated photo warnings.

Critical issues block publishing. Warnings require explicit admin
acknowledgement. Info notes never block. The publish dialog shows every issue
with a remedy. A test-photo preview can fill 12, 20, 40 or 100 synthetic photos
without saving and reports used/unused photos, duplicated/removed spreads and
warnings.

## 7. Permissions

| Action                                        | Designer      | Admin              |
| --------------------------------------------- | ------------- | ------------------ |
| View templates, drafts and versions           | Yes           | Yes                |
| Create/edit/duplicate drafts                  | Yes           | Yes                |
| Submit for review                             | Yes           | Yes                |
| Manage licensed assets                        | Yes           | Yes                |
| Preview with test photos                      | Yes           | Yes                |
| Publish / rollback                            | No            | Yes + step-up      |
| Unpublish / archive / restore visibility      | No            | Yes + step-up      |
| Price, featured, series/group, status changes | No            | Yes + step-up      |
| Delete/soft-delete                            | No            | Yes                |
| Catalog group/series rename/reorder           | Yes (no hide) | Yes (hide allowed) |
| User management, audit log                    | No            | Yes                |

All routes validate IDs, ownership and role server-side and return `404` for
resources outside the caller's access. Admin mutations verify same-origin and
recent step-up where the matrix requires it.

## 8. API surface

Public:

- `GET /v1/catalog/templates` — filters, pagination, published preview metadata.
- `GET /v1/catalog/templates/:slug` — published detail, gallery, preview document.

Admin/designer (`/v1/admin`):

- `GET/POST /templates`, `GET/PATCH /templates/:id`
- `PUT /templates/:id/draft`, `POST /templates/:id/submit`
- `POST /templates/:id/publish`, `POST /templates/:id/rollback`
- `POST /templates/:id/unpublish`, `POST /templates/:id/archive`
- `POST /templates/:id/restore`, `DELETE /templates/:id`
- `POST /templates/:id/duplicate`, `POST /templates/:id/preview`
- `POST /templates/bulk`
- `GET/POST /assets`, `PATCH/DELETE /assets/:id`, `POST /assets/sanitise-svg`
- `GET /catalog/taxonomy`, `POST /catalog/groups`, `POST /catalog/series`,
  `PATCH /catalog/groups/:id`, `PATCH /catalog/series/:id`

List responses support search, status, series, group, featured, sort
(`sort`, `name`, `updated`, `usage`), `limit` and an opaque integer-offset
cursor. Responses include thumbnails, draft/published versions, usage counts and
last editor. Admins can perform bulk unpublish/archive/restore.

## 9. Publish and cache pipeline

1. Save the current editor document as the draft.
2. Validate the document and run preflight.
3. Block critical issues; require warning acknowledgement.
4. Transaction: lock template and draft, publish the draft, archive the previous
   published row, create preview descriptors, update template metadata.
5. Revalidate `/`, `/templates`, `/templates/[slug]` and the admin paths.
6. Storefront pages read the published version and carry a 300-second
   revalidation fallback.
7. Preview descriptors (cover, gallery and spread hints) are stored with the
   immutable version; the storefront uses them for the published preview and
   falls back to the published document. Rendered preview images are a Phase 7
   renderer concern and do not change this contract.

New projects copy the published document. Existing projects are untouched.

## 10. Seeded starter templates

The seed remains idempotent and preserves existing catalog/customer records.

- The original 31 template records and their versions remain.
- Three polished starters were added: **Wanderlight — Travel Journal** (16
  pages), **Little Days — Baby's First Year** (12 pages) and **Ever After —
  Wedding Story** (20 pages).
- Each has a designed cover, varied spreads (title, hero, grid, quote, caption,
  closing), repeatable optional pages, Latin + Amharic typography, and licensed
  original SVG/WebP placeholders.
- Seed re-runs upsert templates, groups, series, themes and site settings without
  duplicating versions. Existing template versions are left untouched.
