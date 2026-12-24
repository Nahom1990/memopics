CREATE TABLE order_internal_notes (
  id uuid PRIMARY KEY DEFAULT luma_uuidv7(),
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  author_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  body text NOT NULL CHECK (length(trim(body)) > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX order_internal_notes_order_idx ON order_internal_notes (order_id, created_at);

CREATE TABLE order_production_copies (
  id uuid PRIMARY KEY DEFAULT luma_uuidv7(),
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  document jsonb NOT NULL,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  archived_at timestamptz
);
CREATE UNIQUE INDEX order_production_copies_one_active ON order_production_copies (order_id) WHERE status = 'active';
CREATE TABLE order_production_copy_revisions (
  id uuid PRIMARY KEY DEFAULT luma_uuidv7(),
  copy_id uuid NOT NULL REFERENCES order_production_copies(id) ON DELETE RESTRICT,
  revision integer NOT NULL CHECK (revision > 0),
  document jsonb NOT NULL,
  actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (copy_id, revision)
);
CREATE TABLE order_render_outputs (
  id uuid PRIMARY KEY DEFAULT luma_uuidv7(),
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  format text NOT NULL DEFAULT 'print_pdf',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'ready', 'failed')),
  object_key text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
