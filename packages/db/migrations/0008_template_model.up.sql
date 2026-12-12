-- Phase 5B-3: complete template/catalog model, publish preview assets, asset
-- governance, designer edit audit and customer project activity.

ALTER TYPE template_status RENAME TO template_status_old;
CREATE TYPE template_status AS ENUM ('draft', 'published', 'unpublished', 'archived');
ALTER TABLE templates ALTER COLUMN status DROP DEFAULT;
ALTER TABLE templates
  ALTER COLUMN status TYPE template_status USING status::text::template_status;
ALTER TABLE templates ALTER COLUMN status SET DEFAULT 'published';
DROP TYPE template_status_old;

ALTER TABLE templates
  ADD COLUMN tags jsonb NOT NULL DEFAULT '[]',
  ADD COLUMN gallery jsonb NOT NULL DEFAULT '[]',
  ADD COLUMN available_sizes jsonb NOT NULL DEFAULT '[]',
  ADD COLUMN available_bindings jsonb NOT NULL DEFAULT '[]',
  ADD COLUMN min_pages integer NOT NULL DEFAULT 4,
  ADD COLUMN max_pages integer NOT NULL DEFAULT 400,
  ADD COLUMN featured boolean NOT NULL DEFAULT false,
  ADD COLUMN translation_key text,
  ADD COLUMN asset_ids jsonb NOT NULL DEFAULT '[]';
ALTER TABLE templates
  ADD CONSTRAINT templates_page_range CHECK (
    min_pages >= 4 AND max_pages >= min_pages AND max_pages <= 400
  );

ALTER TABLE themes ADD COLUMN default_look jsonb NOT NULL DEFAULT '{}';

ALTER TABLE template_assets
  ADD COLUMN public_use boolean NOT NULL DEFAULT true,
  ADD COLUMN sanitised boolean NOT NULL DEFAULT false,
  ADD COLUMN metadata jsonb NOT NULL DEFAULT '{}';

ALTER TABLE template_versions ADD COLUMN preview_assets jsonb NOT NULL DEFAULT '[]';

ALTER TABLE projects
  ADD COLUMN staff_lock_user_id uuid REFERENCES users (id) ON DELETE SET NULL,
  ADD COLUMN staff_lock_at timestamptz,
  ADD COLUMN auto_fill boolean NOT NULL DEFAULT true;

ALTER TABLE document_versions
  ADD COLUMN actor_user_id uuid REFERENCES users (id) ON DELETE SET NULL,
  ADD COLUMN actor_role text;

CREATE TABLE project_activity (
  id uuid PRIMARY KEY DEFAULT luma_uuidv7(),
  project_id uuid NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  type text NOT NULL,
  actor_user_id uuid REFERENCES users (id) ON DELETE SET NULL,
  actor_role text,
  summary text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX project_activity_project_created_idx
  ON project_activity (project_id, created_at DESC);
