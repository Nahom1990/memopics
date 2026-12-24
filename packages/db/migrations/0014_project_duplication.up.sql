ALTER TABLE projects
  ADD COLUMN IF NOT EXISTS duplicate_state text NOT NULL DEFAULT 'ready',
  ADD COLUMN IF NOT EXISTS duplicate_progress integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS duplicate_total integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS duplicate_error text,
  ADD COLUMN IF NOT EXISTS duplicate_source_project_id uuid REFERENCES projects(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS duplicate_started_at timestamptz,
  ADD COLUMN IF NOT EXISTS duplicate_finished_at timestamptz;

ALTER TABLE projects DROP CONSTRAINT IF EXISTS projects_duplicate_state_valid;
ALTER TABLE projects ADD CONSTRAINT projects_duplicate_state_valid
  CHECK (duplicate_state IN ('ready','duplicating','failed'));
ALTER TABLE projects DROP CONSTRAINT IF EXISTS projects_duplicate_progress_valid;
ALTER TABLE projects ADD CONSTRAINT projects_duplicate_progress_valid
  CHECK (duplicate_progress >= 0 AND duplicate_total >= 0 AND duplicate_progress <= duplicate_total);

CREATE INDEX IF NOT EXISTS projects_duplicate_state_idx ON projects (duplicate_state)
  WHERE duplicate_state <> 'ready';
CREATE INDEX IF NOT EXISTS projects_duplicate_source_idx ON projects (duplicate_source_project_id)
  WHERE duplicate_source_project_id IS NOT NULL;
