DROP INDEX IF EXISTS projects_duplicate_source_idx;
DROP INDEX IF EXISTS projects_duplicate_state_idx;
ALTER TABLE projects DROP CONSTRAINT IF EXISTS projects_duplicate_progress_valid;
ALTER TABLE projects DROP CONSTRAINT IF EXISTS projects_duplicate_state_valid;
ALTER TABLE projects
  DROP COLUMN IF EXISTS duplicate_finished_at,
  DROP COLUMN IF EXISTS duplicate_started_at,
  DROP COLUMN IF EXISTS duplicate_source_project_id,
  DROP COLUMN IF EXISTS duplicate_error,
  DROP COLUMN IF EXISTS duplicate_total,
  DROP COLUMN IF EXISTS duplicate_progress,
  DROP COLUMN IF EXISTS duplicate_state;
