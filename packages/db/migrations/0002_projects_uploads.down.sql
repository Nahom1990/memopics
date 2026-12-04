-- 0002 down: remove project/upload pipeline objects.

DROP TABLE IF EXISTS feature_flags;
DROP TABLE IF EXISTS upload_sessions;
DROP TABLE IF EXISTS photo_derivatives;
DROP TABLE IF EXISTS photos;
DROP TABLE IF EXISTS project_product_configs;

DROP INDEX IF EXISTS projects_deleted_at_idx;
DROP INDEX IF EXISTS projects_last_edited_at_idx;
ALTER TABLE projects
  DROP COLUMN IF EXISTS deleted_at,
  DROP COLUMN IF EXISTS last_edited_at;

DROP TYPE IF EXISTS upload_session_state;
DROP TYPE IF EXISTS photo_state;
