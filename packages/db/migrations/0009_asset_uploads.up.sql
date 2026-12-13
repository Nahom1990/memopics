-- Phase 5B asset uploads: direct multipart uploads, immutable asset versions,
-- derivative metadata, template cover/gallery asset references and resumeable
-- upload sessions. Existing URL-registered assets remain valid legacy records.

ALTER TYPE template_asset_kind ADD VALUE IF NOT EXISTS 'cover_image';

DO $$
BEGIN
  CREATE TYPE template_asset_processing_state AS ENUM (
    'uploading', 'processing', 'ready', 'failed'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE template_asset_upload_state AS ENUM (
    'initiated', 'uploading', 'completed', 'aborted', 'expired'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE template_assets
  ADD COLUMN source text,
  ADD COLUMN original_filename text,
  ADD COLUMN storage_bucket text,
  ADD COLUMN storage_key text,
  ADD COLUMN detected_mime_type text,
  ADD COLUMN checksum_sha256 text,
  ADD COLUMN processing_state template_asset_processing_state NOT NULL DEFAULT 'ready',
  ADD COLUMN current_version integer NOT NULL DEFAULT 1,
  ADD COLUMN failure_reason text,
  ADD COLUMN dpi jsonb NOT NULL DEFAULT '{}',
  ADD COLUMN warnings jsonb NOT NULL DEFAULT '[]',
  ADD COLUMN derivatives jsonb NOT NULL DEFAULT '{}';
ALTER TABLE template_assets
  ADD CONSTRAINT template_assets_version_positive CHECK (current_version > 0);

CREATE INDEX template_assets_processing_state_idx
  ON template_assets (processing_state);

CREATE TABLE template_asset_versions (
  id uuid PRIMARY KEY DEFAULT luma_uuidv7(),
  asset_id uuid NOT NULL REFERENCES template_assets (id) ON DELETE CASCADE,
  version integer NOT NULL,
  original_filename text NOT NULL,
  bucket text NOT NULL,
  object_key text NOT NULL,
  mime_type text NOT NULL,
  size_bytes bigint NOT NULL DEFAULT 0,
  width_px integer,
  height_px integer,
  checksum_sha256 text,
  derivatives jsonb NOT NULL DEFAULT '{}',
  warnings jsonb NOT NULL DEFAULT '[]',
  dpi jsonb NOT NULL DEFAULT '{}',
  metadata jsonb NOT NULL DEFAULT '{}',
  created_by uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT template_asset_versions_version_positive CHECK (version > 0)
);
CREATE UNIQUE INDEX template_asset_versions_asset_version_unique
  ON template_asset_versions (asset_id, version);
CREATE INDEX template_asset_versions_asset_created_idx
  ON template_asset_versions (asset_id, created_at);

CREATE TABLE template_asset_uploads (
  id uuid PRIMARY KEY DEFAULT luma_uuidv7(),
  asset_id uuid NOT NULL REFERENCES template_assets (id) ON DELETE CASCADE,
  version integer NOT NULL,
  s3_upload_id text NOT NULL,
  bucket text NOT NULL,
  object_key text NOT NULL,
  part_size_bytes bigint NOT NULL,
  total_parts integer NOT NULL,
  declared_size_bytes bigint NOT NULL,
  declared_mime_type text NOT NULL,
  state template_asset_upload_state NOT NULL DEFAULT 'initiated',
  expires_at timestamptz NOT NULL,
  created_by uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT template_asset_uploads_version_positive CHECK (version > 0),
  CONSTRAINT template_asset_uploads_parts_positive CHECK (total_parts > 0)
);
CREATE INDEX template_asset_uploads_asset_idx ON template_asset_uploads (asset_id);
CREATE INDEX template_asset_uploads_state_expires_idx
  ON template_asset_uploads (state, expires_at);

ALTER TABLE templates
  ADD COLUMN cover_asset_id uuid REFERENCES template_assets (id) ON DELETE SET NULL,
  ADD COLUMN cover_alt text,
  ADD COLUMN cover_focus_x integer NOT NULL DEFAULT 50,
  ADD COLUMN cover_focus_y integer NOT NULL DEFAULT 50,
  ADD COLUMN gallery_assets jsonb NOT NULL DEFAULT '[]';
ALTER TABLE templates
  ADD CONSTRAINT templates_cover_focus_range CHECK (
    cover_focus_x BETWEEN 0 AND 100 AND cover_focus_y BETWEEN 0 AND 100
  );
CREATE INDEX templates_cover_asset_id_idx ON templates (cover_asset_id);
