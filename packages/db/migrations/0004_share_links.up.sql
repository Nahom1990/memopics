-- 0004 read-only share links for the editor preview.

CREATE TABLE project_share_links (
  id uuid PRIMARY KEY DEFAULT luma_uuidv7(),
  project_id uuid NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  token_prefix text NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_viewed_at timestamptz,
  view_count integer NOT NULL DEFAULT 0,
  CONSTRAINT share_links_view_count_nonnegative CHECK (view_count >= 0)
);
CREATE INDEX project_share_links_project_id_idx ON project_share_links (project_id);
CREATE INDEX project_share_links_expires_at_idx ON project_share_links (expires_at);
