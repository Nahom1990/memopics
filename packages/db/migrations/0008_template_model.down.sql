-- Reverse Phase 5B-3 model additions. `unpublished` cannot be represented by
-- the older enum, so it is mapped to the older hidden state `archived`.
DROP TABLE IF EXISTS project_activity;

ALTER TABLE document_versions
  DROP COLUMN IF EXISTS actor_role,
  DROP COLUMN IF EXISTS actor_user_id;

ALTER TABLE projects
  DROP COLUMN IF EXISTS auto_fill,
  DROP COLUMN IF EXISTS staff_lock_at,
  DROP COLUMN IF EXISTS staff_lock_user_id;

ALTER TABLE template_versions DROP COLUMN IF EXISTS preview_assets;

ALTER TABLE template_assets
  DROP COLUMN IF EXISTS metadata,
  DROP COLUMN IF EXISTS sanitised,
  DROP COLUMN IF EXISTS public_use;

ALTER TABLE themes DROP COLUMN IF EXISTS default_look;

ALTER TABLE templates DROP CONSTRAINT IF EXISTS templates_page_range;
ALTER TABLE templates
  DROP COLUMN IF EXISTS asset_ids,
  DROP COLUMN IF EXISTS translation_key,
  DROP COLUMN IF EXISTS featured,
  DROP COLUMN IF EXISTS max_pages,
  DROP COLUMN IF EXISTS min_pages,
  DROP COLUMN IF EXISTS available_bindings,
  DROP COLUMN IF EXISTS available_sizes,
  DROP COLUMN IF EXISTS gallery,
  DROP COLUMN IF EXISTS tags;

ALTER TYPE template_status RENAME TO template_status_new;
CREATE TYPE template_status AS ENUM ('draft', 'published', 'archived');
ALTER TABLE templates ALTER COLUMN status DROP DEFAULT;
ALTER TABLE templates
  ALTER COLUMN status TYPE template_status USING (
    CASE WHEN status::text = 'unpublished' THEN 'archived' ELSE status::text END
  )::template_status;
ALTER TABLE templates ALTER COLUMN status SET DEFAULT 'published';
DROP TYPE template_status_new;
