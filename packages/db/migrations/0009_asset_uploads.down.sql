-- Reverse Phase 5B asset uploads. Cover/gallery uploads are downgraded to their
-- legacy URL fields where possible; uploaded binary records and versions are
-- removed.

DROP INDEX IF EXISTS templates_cover_asset_id_idx;
ALTER TABLE templates
  DROP CONSTRAINT IF EXISTS templates_cover_focus_range,
  DROP COLUMN IF EXISTS gallery_assets,
  DROP COLUMN IF EXISTS cover_focus_y,
  DROP COLUMN IF EXISTS cover_focus_x,
  DROP COLUMN IF EXISTS cover_alt,
  DROP COLUMN IF EXISTS cover_asset_id;

DROP TABLE IF EXISTS template_asset_uploads;
DROP TABLE IF EXISTS template_asset_versions;

DROP INDEX IF EXISTS template_assets_processing_state_idx;
ALTER TABLE template_assets
  DROP CONSTRAINT IF EXISTS template_assets_version_positive,
  DROP COLUMN IF EXISTS derivatives,
  DROP COLUMN IF EXISTS warnings,
  DROP COLUMN IF EXISTS dpi,
  DROP COLUMN IF EXISTS failure_reason,
  DROP COLUMN IF EXISTS current_version,
  DROP COLUMN IF EXISTS processing_state,
  DROP COLUMN IF EXISTS checksum_sha256,
  DROP COLUMN IF EXISTS detected_mime_type,
  DROP COLUMN IF EXISTS storage_key,
  DROP COLUMN IF EXISTS storage_bucket,
  DROP COLUMN IF EXISTS original_filename,
  DROP COLUMN IF EXISTS source;

DROP TYPE IF EXISTS template_asset_upload_state;
DROP TYPE IF EXISTS template_asset_processing_state;

ALTER TYPE template_asset_kind RENAME TO template_asset_kind_old;
CREATE TYPE template_asset_kind AS ENUM (
  'sticker', 'background', 'sample_photo', 'logo', 'font'
);
ALTER TABLE template_assets ALTER COLUMN kind DROP DEFAULT;
ALTER TABLE template_assets
  ALTER COLUMN kind TYPE template_asset_kind
  USING (CASE WHEN kind::text = 'cover_image' THEN 'sticker' ELSE kind::text END)::template_asset_kind;
DROP TYPE template_asset_kind_old;
