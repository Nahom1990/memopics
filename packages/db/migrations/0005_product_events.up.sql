-- 0005 first-party product events. No PII, no photo content, no third parties.

CREATE TABLE product_events (
  id uuid PRIMARY KEY DEFAULT luma_uuidv7(),
  project_id uuid REFERENCES projects (id) ON DELETE CASCADE,
  name text NOT NULL,
  properties jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT product_events_name_format CHECK (name ~ '^[a-z][a-z0-9_.-]{0,63}$'),
  CONSTRAINT product_events_properties_object CHECK (jsonb_typeof(properties) = 'object')
);
CREATE INDEX product_events_project_id_created_at_idx ON product_events (project_id, created_at DESC);
CREATE INDEX product_events_created_at_idx ON product_events (created_at);
