-- 0002 projects, photos, uploads, derivatives and feature flags.

CREATE TYPE photo_state AS ENUM ('uploading', 'processing', 'ready', 'warning', 'failed');
CREATE TYPE upload_session_state AS ENUM ('initiated', 'uploading', 'completed', 'aborted', 'expired');

ALTER TABLE projects
  ADD COLUMN last_edited_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN deleted_at timestamptz;
CREATE INDEX projects_last_edited_at_idx ON projects (last_edited_at DESC);
CREATE INDEX projects_deleted_at_idx ON projects (deleted_at);

CREATE TABLE project_product_configs (
  project_id uuid PRIMARY KEY REFERENCES projects (id) ON DELETE CASCADE,
  size_key text NOT NULL,
  binding_key text NOT NULL,
  cover_key text NOT NULL,
  page_count integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT project_product_configs_page_count_check CHECK (page_count BETWEEN 4 AND 400)
);

CREATE TABLE photos (
  id uuid PRIMARY KEY DEFAULT luma_uuidv7(),
  project_id uuid NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  original_bucket text NOT NULL,
  original_key text NOT NULL,
  original_filename text NOT NULL,
  original_size_bytes bigint NOT NULL,
  declared_mime_type text NOT NULL,
  detected_mime_type text,
  state photo_state NOT NULL DEFAULT 'uploading',
  width integer,
  height integer,
  captured_at timestamptz,
  camera_make text,
  camera_model text,
  lens text,
  exif jsonb NOT NULL DEFAULT '{}'::jsonb,
  perceptual_hash text,
  blur_score real,
  exposure jsonb NOT NULL DEFAULT '{}'::jsonb,
  dominant_colors jsonb NOT NULL DEFAULT '[]'::jsonb,
  dpi jsonb NOT NULL DEFAULT '{}'::jsonb,
  warnings jsonb NOT NULL DEFAULT '[]'::jsonb,
  failure_reason text,
  face_boxes jsonb,
  processing_started_at timestamptz,
  processed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT photos_size_nonnegative CHECK (original_size_bytes >= 0),
  CONSTRAINT photos_dimensions_positive CHECK ((width IS NULL OR width > 0) AND (height IS NULL OR height > 0)),
  CONSTRAINT photos_original_key_unique UNIQUE (original_bucket, original_key)
);
CREATE INDEX photos_project_id_idx ON photos (project_id);
CREATE INDEX photos_project_state_idx ON photos (project_id, state);
CREATE INDEX photos_project_hash_idx ON photos (project_id, perceptual_hash);
CREATE INDEX photos_processing_started_idx ON photos (processing_started_at);

CREATE TABLE photo_derivatives (
  id uuid PRIMARY KEY DEFAULT luma_uuidv7(),
  photo_id uuid NOT NULL REFERENCES photos (id) ON DELETE CASCADE,
  kind text NOT NULL,
  bucket text NOT NULL,
  object_key text NOT NULL,
  mime_type text NOT NULL,
  width integer NOT NULL,
  height integer NOT NULL,
  size_bytes bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT photo_derivatives_kind_check CHECK (kind IN ('thumb', 'preview', 'edit')),
  CONSTRAINT photo_derivatives_size_nonnegative CHECK (size_bytes >= 0),
  CONSTRAINT photo_derivatives_photo_kind_unique UNIQUE (photo_id, kind)
);
CREATE INDEX photo_derivatives_photo_id_idx ON photo_derivatives (photo_id);

CREATE TABLE upload_sessions (
  id uuid PRIMARY KEY DEFAULT luma_uuidv7(),
  project_id uuid NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  photo_id uuid NOT NULL REFERENCES photos (id) ON DELETE CASCADE,
  s3_upload_id text NOT NULL,
  bucket text NOT NULL,
  object_key text NOT NULL,
  part_size_bytes integer NOT NULL,
  total_parts integer NOT NULL,
  declared_size_bytes bigint NOT NULL,
  declared_mime_type text NOT NULL,
  state upload_session_state NOT NULL DEFAULT 'initiated',
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT upload_sessions_photo_unique UNIQUE (photo_id),
  CONSTRAINT upload_sessions_parts_positive CHECK (part_size_bytes > 0 AND total_parts > 0),
  CONSTRAINT upload_sessions_size_nonnegative CHECK (declared_size_bytes >= 0)
);
CREATE INDEX upload_sessions_project_id_idx ON upload_sessions (project_id);
CREATE INDEX upload_sessions_state_expires_idx ON upload_sessions (state, expires_at);

CREATE TABLE feature_flags (
  key text PRIMARY KEY,
  enabled boolean NOT NULL DEFAULT false,
  description text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);
