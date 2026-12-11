-- Phase 5B-2: immutable template versions, reusable assets and the project's
-- source version. Existing catalog rows and projects are preserved.

CREATE TYPE template_version_status AS ENUM ('draft', 'published', 'archived');
CREATE TYPE template_asset_kind AS ENUM ('sticker', 'background', 'sample_photo', 'logo', 'font');

CREATE TABLE template_versions (
  id uuid PRIMARY KEY DEFAULT luma_uuidv7(),
  template_id uuid NOT NULL REFERENCES templates (id) ON DELETE CASCADE,
  version integer NOT NULL,
  status template_version_status NOT NULL DEFAULT 'draft',
  document jsonb NOT NULL,
  change_summary text,
  created_by uuid REFERENCES users (id) ON DELETE SET NULL,
  published_by uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  CHECK (version > 0)
);
CREATE UNIQUE INDEX template_versions_template_version_unique
  ON template_versions (template_id, version);
CREATE UNIQUE INDEX template_versions_one_draft
  ON template_versions (template_id) WHERE status = 'draft';
CREATE UNIQUE INDEX template_versions_one_published
  ON template_versions (template_id) WHERE status = 'published';
CREATE INDEX template_versions_template_status_idx
  ON template_versions (template_id, status);

ALTER TABLE projects
  ADD COLUMN template_version_id uuid REFERENCES template_versions (id) ON DELETE SET NULL;
CREATE INDEX projects_template_version_id_idx ON projects (template_version_id);

CREATE TABLE template_assets (
  id uuid PRIMARY KEY DEFAULT luma_uuidv7(),
  name text NOT NULL,
  kind template_asset_kind NOT NULL,
  url text NOT NULL,
  mime_type text NOT NULL,
  size_bytes bigint NOT NULL DEFAULT 0,
  width_px integer,
  height_px integer,
  licence text NOT NULL,
  licence_url text,
  attribution text,
  tags jsonb NOT NULL DEFAULT '[]',
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (size_bytes >= 0),
  CHECK (width_px IS NULL OR width_px > 0),
  CHECK (height_px IS NULL OR height_px > 0),
  CHECK (length(btrim(licence)) > 0)
);
CREATE INDEX template_assets_kind_active_idx ON template_assets (kind, is_active);
CREATE INDEX template_assets_created_at_idx ON template_assets (created_at);
