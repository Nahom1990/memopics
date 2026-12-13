# ADR 0029 — Template asset storage, delivery and URL import

- Status: accepted
- Date: 2026-12-13
- Context: Phase 5B asset uploads

## Decision

Template assets are uploaded directly to our storage through short-lived
presigned multipart URLs. The API stores upload sessions, declared size and MIME
type, and a version row before any bytes arrive. The browser never receives
long-lived credentials.

Storage layout is separated from customer photos:

- private immutable originals: `template-assets/{assetId}/v{version}/original.*`
  in the originals bucket;
- derivatives: `template-assets/{assetId}/v{version}/{thumb|card|detail|edit|social}.webp`
  in the derivatives bucket;
- sanitised SVG substitutes the stored original with the sanitised bytes and is
  served with `image/svg+xml`.

Originals are never public. The admin and storefront resolve short-lived signed
URLs for derivatives. No public-CDN delivery path is enabled in this phase. A
published template used by the storefront therefore reads signed URLs from the
catalog response; the signing expiry is configurable and the URL is scoped to a
single object key.

Replacing a file keeps the asset id. A new version is uploaded and processed
before `currentVersion`, preview URLs and licence checks move to it. If
processing fails, the previous preview and version remain available while the
asset reports the failure. Every version keeps its filename, MIME type,
checksum, dimensions and processing metadata for audit.

## Processing contract

- Detect file type from magic bytes, not the filename.
- Accept JPEG, PNG, WebP, HEIC/HEIF (converted to JPEG) and SVG.
- Apply EXIF orientation, convert to sRGB, generate thumb/card/detail/edit/social
  derivatives and compute DPI against the sold sizes.
- Warn when the source is too small or low-DPI for larger products.
- Sanitise SVG on the server before storage or delivery: remove scripts,
  event handlers, `foreignObject`, external references and unsafe CSS, and
  reject invalid dimensions and oversized files.
- Store immutable originals privately and write a `template_asset_versions` row
  for every upload.

## URL import policy

URL registration is an advanced admin-only fallback and is disabled by default
(`ASSET_URL_IMPORT_ENABLED=false`). When enabled, the API:

1. accepts only `http`/`https`;
2. resolves the host and rejects loopback, link-local, private, multicast and
   other non-public addresses (including DNS rebinding-safe checks);
3. enforces a redirect limit and revalidates every redirect target;
4. caps the response body and stream duration;
5. copies the bytes into our storage instead of hotlinking;
6. validates the detected type and licence before creating the asset record.

The asset library never exposes a hotlink-only path. Any imported URL is
recorded as provenance, not as the delivery URL.

## Export and import packages

Packages are zips containing template JSON, theme, referenced asset binaries,
licence metadata and a checksummed manifest with format and schema versions.
Export supports one template or all published templates. Import:

- validates the manifest, checksums, schema and licences;
- previews the templates and assets that will be created;
- creates draft templates only;
- reuses assets with matching checksums;
- handles slug conflicts with `rename`, `skip` or `fail`;
- never overwrites published templates silently.

CLI equivalents are `pnpm templates:export` and `pnpm templates:import` for
local builds and production promotion.

## Consequences

- Customers cannot upload to, list or read the template asset library.
- Template sample photos are authoring aids. Starting a project clears sample
  references and template asset binaries before customer autofill, so samples
  never enter a customer photo library or render in a customer book.
- Stickers, logos and backgrounds uploaded in the library are rendered as image
  layers in template mode. They do not become selectable customer assets unless
  a later phase exposes explicitly public assets.
- Asset deletion is blocked while a published template uses the asset. An
  explicit admin override archives it instead of breaking published books.
  Draft-only references are cleaned before a hard delete.
- The Phase 7 renderer can add public-CDN delivery or rendered previews without
  changing the immutable-version or licensing contracts.

## Alternatives considered

- **Hotlink licensed CDN URLs** — rejected because URLs rot, bypass our
  licence/type checks and leak customer requests to third parties.
- **Store asset binaries in the same prefix as customer photos** — rejected
  because it mixes privacy domains and makes role/IDOR and deletion rules
  harder to reason about.
- **Public originals** — rejected because unpublished template material and
  licensed samples must not be enumerable.
- **Defer binary uploads to Phase 7** — rejected because the admin needs a
  complete authoring workflow now.
