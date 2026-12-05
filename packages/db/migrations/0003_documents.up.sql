-- 0003 project documents, optimistic revisions and snapshots.

CREATE TABLE documents (
  id uuid PRIMARY KEY DEFAULT luma_uuidv7(),
  project_id uuid NOT NULL UNIQUE REFERENCES projects (id) ON DELETE CASCADE,
  revision integer NOT NULL DEFAULT 0,
  document jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT documents_revision_nonnegative CHECK (revision >= 0)
);
CREATE INDEX documents_project_id_idx ON documents (project_id);

CREATE TABLE document_versions (
  id uuid PRIMARY KEY DEFAULT luma_uuidv7(),
  document_id uuid NOT NULL REFERENCES documents (id) ON DELETE CASCADE,
  revision integer NOT NULL,
  document jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT document_versions_revision_positive CHECK (revision > 0),
  CONSTRAINT document_versions_document_revision_unique UNIQUE (document_id, revision)
);
CREATE INDEX document_versions_document_id_idx ON document_versions (document_id);
