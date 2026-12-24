CREATE TABLE IF NOT EXISTS orders (
  id uuid PRIMARY KEY DEFAULT luma_uuidv7(),
  code text NOT NULL,
  project_id uuid REFERENCES projects(id) ON DELETE SET NULL,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  guest_session_id uuid REFERENCES guest_sessions(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'awaiting_payment',
  production_stage text,
  revision integer NOT NULL DEFAULT 1,
  currency text NOT NULL,
  price_list_version_id uuid REFERENCES price_list_versions(id) ON DELETE SET NULL,
  price_list_version integer NOT NULL,
  selections jsonb NOT NULL DEFAULT '{}'::jsonb,
  quote jsonb NOT NULL,
  copies integer NOT NULL DEFAULT 1,
  subtotal_minor integer NOT NULL,
  rounding_minor integer NOT NULL DEFAULT 0,
  total_minor integer NOT NULL,
  deposit_minor integer NOT NULL,
  balance_minor integer NOT NULL,
  deposit_percent integer NOT NULL,
  balance_percent integer NOT NULL,
  acknowledged_warnings jsonb NOT NULL DEFAULT '[]'::jsonb,
  contact_name text NOT NULL,
  contact_phone text NOT NULL,
  contact_email text,
  contact_note text NOT NULL DEFAULT '',
  delivery_preference text NOT NULL,
  project_title text NOT NULL,
  document_revision integer NOT NULL,
  idempotency_scope text,
  idempotency_key text,
  idempotency_hash text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz,
  completed_at timestamptz,
  CONSTRAINT orders_code_unique UNIQUE (code),
  CONSTRAINT orders_status_valid CHECK (status IN ('awaiting_payment','payment_received','in_progress','ready','completed','cancelled')),
  CONSTRAINT orders_production_stage_valid CHECK (production_stage IS NULL OR production_stage IN ('Design check','Printing','Binding','Finishing')),
  CONSTRAINT orders_copies_positive CHECK (copies BETWEEN 1 AND 20),
  CONSTRAINT orders_amounts_nonnegative CHECK (subtotal_minor >= 0 AND rounding_minor >= 0 AND total_minor >= 0 AND deposit_minor >= 0 AND balance_minor >= 0),
  CONSTRAINT orders_split_check CHECK (deposit_percent + balance_percent = 100 AND deposit_percent BETWEEN 0 AND 100),
  CONSTRAINT orders_delivery_valid CHECK (delivery_preference IN ('pickup','delivery')),
  CONSTRAINT orders_revision_positive CHECK (revision > 0),
  CONSTRAINT orders_contact_phone_e164 CHECK (contact_phone ~ '^\+[1-9][0-9]{6,14}$')
);

CREATE UNIQUE INDEX IF NOT EXISTS orders_code_lookup ON orders (lower(code));
CREATE INDEX IF NOT EXISTS orders_user_id_created_idx ON orders (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS orders_guest_session_id_idx ON orders (guest_session_id);
CREATE INDEX IF NOT EXISTS orders_project_id_idx ON orders (project_id);
CREATE INDEX IF NOT EXISTS orders_status_idx ON orders (status);
CREATE UNIQUE INDEX IF NOT EXISTS orders_one_active_project ON orders (project_id)
  WHERE project_id IS NOT NULL AND status <> 'cancelled';
CREATE UNIQUE INDEX IF NOT EXISTS orders_idempotency_unique ON orders (idempotency_scope, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS order_snapshots (
  order_id uuid PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  document jsonb NOT NULL,
  product_config jsonb NOT NULL,
  size_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  production_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  assets jsonb NOT NULL DEFAULT '{}'::jsonb,
  photo_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  quote_lines jsonb NOT NULL DEFAULT '[]'::jsonb,
  acknowledged_warnings jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION luma_order_snapshot_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Order snapshots are immutable';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS order_snapshots_immutable ON order_snapshots;
CREATE TRIGGER order_snapshots_immutable
  BEFORE UPDATE OR DELETE ON order_snapshots
  FOR EACH ROW EXECUTE FUNCTION luma_order_snapshot_immutable();

CREATE TABLE IF NOT EXISTS order_status_events (
  id uuid PRIMARY KEY DEFAULT luma_uuidv7(),
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  from_status text,
  to_status text NOT NULL,
  actor_type text NOT NULL,
  actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  note text,
  customer_message text,
  production_stage text,
  reopened boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT order_status_events_to_status_valid CHECK (to_status IN ('awaiting_payment','payment_received','in_progress','ready','completed','cancelled')),
  CONSTRAINT order_status_events_actor_valid CHECK (actor_type IN ('customer','admin','system'))
);
CREATE INDEX IF NOT EXISTS order_status_events_order_created_idx ON order_status_events (order_id, created_at, id);

CREATE TABLE IF NOT EXISTS order_payments (
  id uuid PRIMARY KEY DEFAULT luma_uuidv7(),
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  kind text NOT NULL,
  amount_minor integer NOT NULL,
  bank_name text,
  bank_account_id uuid REFERENCES pricing_bank_accounts(id) ON DELETE SET NULL,
  reference text,
  transaction_id text,
  received_at timestamptz NOT NULL,
  note text NOT NULL DEFAULT '',
  recorded_by uuid REFERENCES users(id) ON DELETE SET NULL,
  voided_at timestamptz,
  void_reason text,
  voided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT order_payments_kind_valid CHECK (kind IN ('payment','refund')),
  CONSTRAINT order_payments_amount_positive CHECK (amount_minor > 0),
  CONSTRAINT order_payments_void_check CHECK ((voided_at IS NULL AND void_reason IS NULL) OR (voided_at IS NOT NULL AND void_reason IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS order_payments_order_created_idx ON order_payments (order_id, created_at);
CREATE TRIGGER order_payments_no_delete
  BEFORE DELETE ON order_payments
  FOR EACH ROW EXECUTE FUNCTION luma_order_snapshot_immutable();

CREATE TABLE IF NOT EXISTS order_payment_reports (
  id uuid PRIMARY KEY DEFAULT luma_uuidv7(),
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  bank_name text NOT NULL,
  reference text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(),
  dismissed_at timestamptz,
  dismissed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT order_payment_reports_status_valid CHECK (status IN ('pending','dismissed','accepted'))
);
CREATE UNIQUE INDEX IF NOT EXISTS order_payment_reports_one_pending
  ON order_payment_reports (order_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS order_payment_reports_order_idx ON order_payment_reports (order_id, created_at DESC);

ALTER TABLE projects ADD COLUMN IF NOT EXISTS order_lock_id uuid REFERENCES orders(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS projects_order_lock_id_idx ON projects (order_lock_id);

