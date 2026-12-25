# Admin guide

This guide is for the person who owns the Luma catalog. It covers the admin
account, two-factor sign-in, the team, the audit log, template authoring,
catalog groups, licensed assets and designer project access. The customer
storefront and editor remain the same.

## 1. Create the first admin (once)

This is a server/terminal step, not something done in the browser.

```bash
pnpm db:migrate
pnpm admin:create --email owner@example.com
```

The command prints a **one-time setup link**. It works for 30 minutes and only
once. Open it on the same deployment, then continue with step 2. Do not email the
link, paste it into a ticket or commit it.

The command refuses to run if an admin already exists. That is intentional: use
**Users → Invite a team member** for every later admin or designer.

## 2. Sign in and set up the authenticator

1. Open `/admin`. If you are signed out, Luma sends you to sign in.
2. Enter your email and use the magic link.
3. After the link opens, Luma asks you to set up two-factor authentication.
4. Scan the QR code with an authenticator app (1Password, Google Authenticator,
   Authy, Microsoft Authenticator, etc.) or type the manual key.
5. Enter the current six-digit code and choose **Verify and enable**.
6. **Save the ten recovery codes offline now.** They are shown once. Each works
   once if you lose the authenticator. Treat them like backup keys.

Every new browser session asks for a six-digit code after the magic link. Admin
and designer sessions expire after a period of inactivity (30 minutes for
admins, 60 minutes for designers by default) and have an absolute maximum
(8 hours for admins, 12 hours for designers). These are configurable by the
operator.

## Handling an order (day-to-day)

1. Open **Orders** in the admin sidebar (or the **Orders** section of the
   dashboard). The top cards show awaiting-payment, paid/not-started, in-progress,
   ready, completed-this-month and non-voided revenue received this month.
2. Use **Needs attention** for orders unpaid past the configured days, customer
   payment reports awaiting verification, and ready books not collected. Use the
   search box for a tolerant order number, customer name or phone suffix, then
   narrow with status/payment/date/binding/size/reported-payment filters. Press
   **Export CSV** only when you need the audited spreadsheet containing customer
   contact details.
3. Open an order. Check the customer contact, book choices and itemised pricing
   snapshot, pre-flight warnings the customer acknowledged, payment summary,
   timeline, internal notes and consent record.
4. When a customer taps **I have paid**, a yellow **Customer reports payment**
   card appears. Press **Use these details** to copy their bank/reference into the
   Record payment form (or Dismiss only if it is clearly not a payment). Enter the
   amount in ETB, the bank, reference and received date, then **Record payment**.
   If the amount covers the required deposit, **Mark as payment received** becomes
   available; recording a payment never changes status automatically. If the
   amount differs from due, review the warning first. To reverse an entry, give a
   reason and **Void** it — payment rows are never deleted. Cancelled paid orders
   can record a manual refund.
5. Move the order through the allowed status buttons (only legal transitions are
   offered). Cancelling after payment, moving back, or reopening a closed order
   requires a reason; reopening also requires the admin step-up session. Add an
   optional staff-only note and/or a customer-visible message (shown on tracking
   and in the status email), then **Update status**. If someone else changed the
   order, Luma shows a conflict and offers **Reload order** so you do not overwrite
   their change.
6. Inside **In progress**, set the workshop stage: Design check, Printing, Binding
   or Finishing. Print the A4 **Order sheet** for the bench (large order number,
   QR link back to the admin order, paper/cover/copies/extras, stage checkboxes
   and handwritten note space).
7. To prepare production, open **Production copy**. The customer's final version
   is read-only; use **Open customer's final version** to inspect it at any time.
   Press **Create production copy & open canvas editor** to create a separate
   working document in the full visual book editor. Use the same canvas, layouts,
   photos, text, backgrounds, stickers, photo adjustments, undo/redo and history
   as the customer editor; autosave records each saved revision and the top bar
   shows **Saved · Rev N**. The ordered size, binding and cover type are locked,
   and photo uploads/deletions are disabled because production reuses the
   customer's snapshot photos read-only. Use **Customer's final version** to
   compare against the read-only snapshot and **Revisions & reset** to inspect
   saved canvas revisions. Resetting asks for confirmation and a reason, archives
   the old working copy read-only and starts a fresh revision-1 copy from the
   customer snapshot. Customer projects and snapshots never change. Missing
   photos show “Photo no longer available” after retention. **Generate print PDF**
   is intentionally disabled until Phase 7.
8. If the owner asks to erase a customer's personal data, open the order, press
   **Erase customer personal data** and confirm. Name, phone, email and note are
   replaced with anonymised placeholders; amounts, statuses and audit stay.
   Only admins with a recent authenticator step-up can do this.

Designers see a limited production view (order number, project title, book
format, status, production stage and production copy) and can move paid orders
into/through production or edit the production copy. They cannot see customer
contact, delivery, prices, payments or bank references, export CSV, open the
dashboard, add internal notes, cancel/reopen/complete orders or erase data.

## 3. The admin shell

| Section          | What it does                                                                                                                                                                                                                                                                                                                                         |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dashboard        | Order operations cards (awaiting payment, paid/not started, in-progress, ready, completed/revenue this month) and links to needs-attention orders; plus template counts, recent edits/projects and catalog items needing attention.                                                                                                                  |
| Orders           | Search/filter/export orders and open order detail for status, payments, notes, consent, erasure, production copy and printable order sheet. Designers see the redacted production view.                                                                                                                                                              |     |
| Templates        | Filter/sort by status, series, group or featured; inspect thumbnails, usage and last editor; bulk unpublish/archive/restore; open the editor, metadata form and version history.                                                                                                                                                                     |
| Catalog groups   | Rename and reorder storefront groups and series. Admins can hide a group or series without deleting its templates.                                                                                                                                                                                                                                   |
| Assets           | Upload reusable photos, cover images, backgrounds, stickers, logos and fonts with a licence, attribution and public-use flag; search, filter, bulk-tag and delete with usage guards.                                                                                                                                                                 |
| Projects         | Search customer projects and open one in the editor as a designer or admin. Every staff open is audited.                                                                                                                                                                                                                                             |
| Pricing          | Edit the draft price list (papers grid with optional spread overrides, bindings, covers, premium board, extras, settings), validate, publish/restore/diff versions, import/export paper CSV, run test quotes, and admin-only designer grants, bank-account links and pricing audit. Designers see no prices unless an admin grants read-only access. |
| Print settings   | Admin-only. Cover spine constants, size catalog, printability matrix and equipment registry.                                                                                                                                                                                                                                                         |
| Payment settings | Admin-only. Add, edit, deactivate or delete manual-payment bank/mobile-money accounts shown to customers while active. Seeded accounts say “EXAMPLE, replace” until the owner replaces them.                                                                                                                                                         |
| Users            | Admin-only. Invite staff, change roles, disable/enable accounts, reset 2FA.                                                                                                                                                                                                                                                                          |
| Audit log        | Admin-only. Filter who changed what, when, entity and request id.                                                                                                                                                                                                                                                                                    |

The sidebar hides admin-only sections from designers. Designers can read the
dashboard, draft templates, submit them for review, manage assets and help with
customer projects. They cannot manage users, read the assignment log, change
pricing, payment settings or publish/roll back a template. A designer opening
**Pricing** without a grant sees only a restricted-access message; an admin can
grant read-only price access from **Pricing → Access & audit**, and the designer
still cannot save drafts, publish, restore versions, import CSV or see audit/
bank/grant lists.

## 4. Invite a designer or admin

1. Go to **Users**.
2. Enter their email and choose **Designer** or **Admin**.
3. Choose **Send invitation**. The recipient gets a link that expires after
   72 hours.
4. The recipient signs in with that email and accepts the invitation.
5. They must set up an authenticator before the admin shell opens.

Only admins can invite. Invitations can be replaced by sending a newer one; the
old link stops working. An invitation sent to the wrong address can be left to
expire — it cannot grant access unless the recipient can also receive that
email's magic link.

## 5. Change a role, disable an account or reset 2FA

On **Users**:

- **Role** changes take effect at the next request. The user's sessions are
  revoked so they must sign in again with the new role.
- **Disable** immediately signs the account out and blocks sign-in. **Enable**
  restores access.
- **Reset 2FA** clears the authenticator and recovery codes. The user must enrol
  again. Their other sessions are revoked.
- The last active admin cannot be demoted or disabled. Promote or invite another
  admin first.

Sensitive changes ask for a fresh code if your last verification was more than
10 minutes ago. This is the step-up prompt, not a bug. Complete it and repeat the
action.

## 6. Audit log

Every team action is recorded: invitation sent/accepted, role change, disable,
enable, 2FA reset, 2FA enrolment and verification, template create/update/
submit/publish/rollback, catalog group/series changes, asset changes, staff
project access, price-list draft save/import/publish/delete/restore, designer
price-grant updates and manual bank-account create/update/delete.

Each row shows the actor, action, entity, a before/after summary and the request
id. Give that request id to a developer when investigating an incident.

## 6a. Pricing, payment accounts and launch review

Open **Pricing** to manage the price list. Prices are stored as whole santim
(100 santim = 1 ETB) and edited in ETB in the workspace; any fraction of a
santim is rounded on entry. The seeded list is a placeholder marked **Prices not
reviewed** and quotes include an unreviewed-price warning.

1. **Draft and publish.** Edits change the single draft only. The editor top bar
   and size dialog estimate from the _active published_ list, so save and
   publish before testing new prices. **Save draft** accepts intermediate work,
   even with validation errors; **Publish draft** refuses errors. Warnings (for
   example a missing size price or unreviewed prices) are listed but do not
   block publishing. Published versions are immutable and the latest published
   version becomes active.
2. **Tabs.** **Papers** edits sheet prices per size and optional spread
   overrides (used only by bindings with “Uses spread pricing”). **Bindings**,
   **Covers**, **Premium board** (per page/spread/book), **Extras** and
   **Settings** (currency, locale, deposit/balance percentages, rounding, prices
   reviewed) follow the same draft/publish rules. See
   [`docs/pricing-spec.md`](pricing-spec.md) for every formula and the worked
   example.
3. **Versions & CSV.** Compare any two versions to see added/changed/removed
   fields, restore a published version into the draft, or export/import the
   paper grid as CSV (CSV amounts are integer santim). Restoring never rewrites
   history; publish to activate it.
4. **Quote calculator.** Test a size, binding, cover, paper, premium board and
   extras against the active list. The API enforces print-catalog offerability
   and returns itemised lines, total, deposit and balance.
5. **Access & audit.** Admin-only. Grant or revoke read-only designer price
   access and inspect recent pricing/payment audit rows. **Payment settings**
   manages manual bank/mobile-money accounts; replace the seeded
   “EXAMPLE, replace” accounts before collecting real payments.
6. **Reviewed prices and launch gate.** Tick **Prices reviewed by owner** in
   Settings, save and publish. Production `pnpm release:check` requires both
   `LEGAL_REVIEW_STATUS=approved` and the active default price list to have
   `pricesReviewed = true`; the seeded placeholder list blocks release until
   then.

## 7. Author and publish a template

1. Open **Templates → Create a template draft**. Name it, optionally choose a
   slug, series, starting price and page configuration, then **Create draft and
   open editor**.
2. Template mode starts from a blank document based on that configuration.
   Use the normal editor tools to lay out the cover and spreads. Open **Images**
   to upload licensed template sample photos. Select a photo slot before
   clicking a sample to place it in that slot, or drag the sample onto a frame.
   Library stickers, logos and backgrounds appear in the Backgrounds and
   Stickers panels and are added as image layers. Sample files never enter
   customer photo libraries.
3. Mark photo and text elements as slots:
   - Use the **Slot tools** toolbar above the canvas. Choose **Tool help** for a
     short explanation of every control. Mark, clear and lock actions need a
     selected canvas element; Theme settings, Saved layouts and Test photos do
     not.
   - Select an element, choose **Photo slot** or **Text slot**, and give it a
     customer-facing label such as “Lead photo” or “Dedication”.
   - Open **Slot & spread settings** to set photo orientation, role, priority,
     may-be-empty, text prompt, maximum characters, dynamic field and auto-fit.
   - Set **Customer can select and edit this element** explicitly. Turn it off
     for fixed decoration or brand marks.
   - Set the spread page type, repeatable/optional flags and min/max repeats.
4. Use **Theme settings** to edit 2–3 accents, Latin and Amharic fonts,
   background and the default photo look. Use **Saved layouts** to save the
   current spread in this browser and apply it elsewhere.
5. Use **Test photos** to fill 12, 20, 40 or 100 synthetic photos without
   saving. Review used/unused photos, duplicated/removed spreads, warnings and
   the page count before publishing.
6. Enter a change summary when you submit or publish. Designers use **Submit
   for review**; an admin reviews the draft in the same editor.
7. Choose **Publish**. The publish dialog runs preflight:
   - **Critical** issues block publishing.
   - **Warnings** ask for confirmation. Tick the acknowledgement above the
     collapsible preflight list; the publish button stays disabled until it is
     checked. Review the list, then publish.
   - **Info** notes never block.
8. Publishing creates an immutable version. The storefront preview and any new
   customer books use that version. Existing customer books keep the version
   they started from.
9. To restore an earlier layout, open the version history and choose
   **Rollback**. Rollback publishes a new version copied from the earlier one;
   it does not rewrite customer books.
10. To withdraw a product, choose **Unpublish** (customer access stops, the
    published version and history remain) or **Archive** (removed from normal
    lists; restorable later). Select several templates and use the bulk bar for
    unpublish, archive or restore.
11. Open **Catalog details** to edit name, slug, description, price, currency,
    series, catalog groups, tags, sizes, bindings, page limits, translation key
    and licensed assets. Choose a cover image and gallery images from the asset
    library, add alt text, drag gallery images into order and set the cover
    focus point. Create a variant to duplicate the template as a new draft and
    rewrite its title/place/accents in one step.

Publishing, rollback, price changes and visibility changes require an admin and
a recent step-up verification. If the prompt appears, enter a fresh code and
retry the action.

### What customers experience

- New projects start from the published template version with the title filled
  in.
- Empty photo slots are filled deterministically by capture date, quality,
  orientation and slot priority the first time the project opens. Customers
  can choose manual placement, re-fill later and undo the whole fill in one
  step. Leftover photos stay in the tray. See `docs/autofill.md`.
- Locked template elements cannot be deleted. The editor explains why when a
  customer tries.
- Published template pages can be flipped through on the storefront without
  starting a project.
- Customers can change the book size from the editor’s **Change book size**
  chip, Settings → **Book size** (desktop/tablet) or **More → Book size**
  (phone). The dialog previews mapping mode, photo-DPI warnings, cover wrap and
  spine fit before applying. The server revalidates the enabled catalog
  combination, template-offered variant and printability matrix; binding,
  cover and page count never change. Photos, crops, adjustments, text and
  customer-added elements are preserved or deterministically adapted, large
  books adapt in a Web Worker, and the change is one undoable history step.
  Offline, save failure and revision-conflict states keep the dialog open with
  a clear message.

### Template size variants and the designer size tools

Published starter templates ship generated variants for every enabled size
allowed by their binding: `20x20` is the base, and `a4`, `27x27`,
`a5-landscape` and `8x10` are marked reviewed (covering portrait, square and
landscape). Other applicable sizes start `auto`. Choose a size in **Template
size** to edit that variant at its target size. **Size matrix** shows pages ×
sizes with status, review/lock state and issue counts; actions include
**Generate all sizes**, **Re-adapt this page**, **Re-adapt this size**, **Mark
reviewed**, **Lock/Unlock page**, **Compare with base** and the out-of-date
banner with **Update auto pages (keep locked pages)** / **Review changes**.
Published versions remain immutable; saving variant edits updates the draft
and publishing includes the variants with the version. Export/import packages
carry variants, statuses and page metadata.

**Offer auto-adapted sizes** is an admin-only setting on each template and is
off by default. When off, only reviewed/custom variants are offered to
customers (auto-adapted variants stay hidden); when on, auto variants are also
offered. `unavailable` variants are never offered. Regenerating after a base
change clears base-modified warnings once the auto pages are updated. Split
covers remain backlog-only.

## 8. Catalog groups and assets

**Catalog groups** edits the filter bar. Rename and reorder groups and series;
admins can hide them. Hiding does not delete templates or change existing
projects.

### Upload files

**Assets** is the licensed library for reusable template material. Drag files
onto the library or choose **Choose files**. JPEG, PNG, WebP, HEIC and SVG are
accepted. Photos default to a 50 MB limit and SVG to 2 MB; the operator can
change these limits. HEIC is converted to JPEG.

The upload dialog asks for a shared licence, tags, source and attribution for
the whole batch. The name is prefilled from each filename. You can pause,
resume, retry or cancel individual files. The dialog shows progress and any
low-DPI or small-image warning. When processing finishes, open an asset to edit
its metadata individually. Select several assets and use the bulk bar to apply a
licence, tags or public-use permission.

Every asset needs a licence. Add a licence URL, source and attribution when they
apply. Set **public use** only when the asset may appear in customer books;
publishing blocks missing, unlicensed, archived or non-public linked assets.
Do not upload material you cannot license for customer books.

### SVG files

SVG is sanitised on the server before it is stored or served. Scripts, event
handlers, `foreignObject`, external references, style blocks and unsafe CSS are
removed. The asset detail page lists what was removed. Invalid or oversized SVG
is rejected. Do not upload SVG that depends on external fonts, images or
scripts; the sanitised result is what customers will see.

### Find, replace and delete

Use search plus the kind, tag, licence and used/unused filters. Each card shows
**used in N templates**. Open the asset to see the templates and signed preview.

**Replace** uploads a new version while keeping the asset id. The old preview
stays available if processing fails. The new version becomes current only after
it processes successfully, and every version remains in the audit history.

Deleting an asset used by a published template is blocked. An admin can override
the guard, which archives the asset instead of breaking published books.
Draft-only references are cleaned before a hard delete. Archived assets cannot
be selected in a template until restored.

## 9. Move templates between environments

### Export

Use **Export package** on a template detail page, **Export all published** on the
Templates page, or the CLI:

```bash
pnpm templates:export --template checkerboard-memories --out ./packages
pnpm templates:export --published --out ./packages
```

The zip contains the template JSON, theme, referenced asset files, licence
metadata and a manifest with format versions and SHA-256 checksums. Keep the zip
with the release or hand it to the production operator.

### Import

On **Templates**, choose the package zip, select the slug-conflict policy
(`rename`, `skip` or `fail`) and choose **Validate and preview**. Review the
templates and assets that will be created, then choose **Import as drafts**.
Nothing is published by import. Published templates are never overwritten
silently. Assets with matching checksums are reused.

CLI equivalent:

```bash
pnpm templates:import ./packages/checkerboard-memories.zip --dry-run
pnpm templates:import ./packages/checkerboard-memories.zip --conflict-policy rename
```

Local builds can export only the templates they need and import them into
production. Asset files and licences travel with the templates, so the same
publish checks apply.

**Catalog groups** and **Catalog details** changes are audited. Price, series,
group, featured and visibility changes require an admin step-up, including when
created from a variant.

## 10. Open a customer project

1. Open **Projects** and search by project title or owner email.
2. Choose **Open project**. The editor opens with staff access and shows a
   **Designer mode** banner. The customer sees a notice that a designer edited
   the book and the recent activity in project settings.
3. Changes are saved to the customer project like any editor session. Every
   staff edit creates a document version with your email/role and a
   `designer_edit` activity entry. The project owner sees the latest document.
4. Use **Lock for review** when the customer must pause editing. Customer saves
   are refused until you unlock. The customer sees a review notice.
5. Open the version history to restore a snapshot. Restore creates a new
   revision from the chosen snapshot; it never deletes the previous revision.

Every staff open is written to the audit log with the actor, role, owner and
project id. Customer-facing activity omits staff emails. Do not open customer
projects for browsing; open only when support or design work requires it.

## 11. If you lose your authenticator

- Use one of your saved recovery codes at the verification screen. It is
  consumed immediately.
- If you have no recovery codes, ask another admin to reset your 2FA from
  **Users**.
- If the only admin is locked out, the bootstrap command deliberately refuses to
  create a second admin. Follow the operator's documented database recovery
  procedure; do not add a shared admin account as a workaround.

## 12. Troubleshooting

| Symptom                                              | What to check                                                                                                                        |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Setup link says invalid/expired                      | Links are single-use and expire after 30 minutes. If no admin exists yet, run the bootstrap command again.                           |
| Magic link never arrives                             | Check spam, then the mail provider/Mailpit. Existing sessions and 2FA still work.                                                    |
| Code rejected                                        | Use the current code, check the device clock is automatic, or use a recovery code. Repeated failures lock verification for a period. |
| “This action needs a fresh two-factor verification”  | Enter a current code in the prompt, then repeat the change.                                                                          |
| Admin page returns 404 while signed in as a customer | Customer accounts cannot open `/admin`. Ask an admin to invite the address.                                                          |
| Publish says warnings need confirmation              | Open the preflight list, review each warning and check the acknowledgement before publishing again.                                  |
| “Save a draft before publishing”                     | The draft was already published and a later save failed. Edit or save the template once, then publish.                               |
| A customer book looks older than the template        | Existing books keep their starting version by design. Start a new project to use the latest published version.                       |
| Upload starts then fails                             | Check the API/worker logs and MinIO. Large files need all multipart parts; paused uploads can be resumed on the same device.         |
| “That file type isn't supported”                     | The server checks file contents, not just the extension. Re-export as JPEG, PNG, WebP, HEIC or SVG.                                  |
| Publish says a cover or gallery alt text is missing  | Add alt text for the cover and every gallery image in **Catalog details**, then publish again.                                       |
| An asset cannot be deleted                           | It is used by a published template. Archive it or ask an admin for the explicit override.                                            |

### Cover spine constants

Cover spines use one configured width per binding in
`ProductRules.bindings[].spineWidthMm` (defaults: hardcover, perfect-bound and
lay-flat 10 mm; Wire-O has no spine). The editor, cover wrap calculation and
pre-flight read this value through `coverWrapMm`; the Phase 7 renderer contract
uses the same function. Print settings must be changed together with the product
rules so existing template versions migrate on read rather than being edited in
place. The minimum spine-text width used by pre-flight defaults to 6 mm.

### Print sizes, equipment and availability

Open **Print settings → Sizes** to add, edit, reorder, enable or disable a trim
size and its bindings, page limits, cover turn-in, bleed/safe/gutter values,
spine widths and price factor. Open **Print settings → Equipment** to maintain
the printer/process registry: sheet or roll limits, borderless capability,
minimum size, finishing type, service status and cost factor. Leave a limit
empty when it has not been checked; empty means “not checked”, not unlimited.

The admin printability matrix previews which size × binding × cover
combinations are printable, why a combination is unavailable and which
printer/process would run it. New combinations start disabled even if they
become printable; switch them on explicitly when the studio is ready to sell
them. Switching or editing catalog entries writes an audit record.

Existing customer projects and template versions keep their creation-time size
and production snapshots when this catalog changes. The storefront, `/start`
configurator and template pages only list currently enabled and printable
sizes. Unavailable choices explain the reason in plain language without
exposing internal printer details.
