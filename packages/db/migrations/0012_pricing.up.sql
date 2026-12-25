CREATE TABLE IF NOT EXISTS price_lists (
  id uuid PRIMARY KEY DEFAULT luma_uuidv7(),
  key text NOT NULL,
  name text NOT NULL,
  active_version_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS price_lists_key_unique ON price_lists (key);

CREATE TABLE IF NOT EXISTS price_list_versions (
  id uuid PRIMARY KEY DEFAULT luma_uuidv7(),
  price_list_id uuid NOT NULL REFERENCES price_lists(id) ON DELETE CASCADE,
  version integer NOT NULL,
  status text NOT NULL DEFAULT 'draft',
  document jsonb NOT NULL,
  change_summary text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  published_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  CONSTRAINT price_list_versions_version_positive CHECK (version > 0),
  CONSTRAINT price_list_versions_status_valid CHECK (status IN ('draft', 'published'))
);
CREATE UNIQUE INDEX IF NOT EXISTS price_list_versions_list_version_unique
  ON price_list_versions (price_list_id, version);
CREATE UNIQUE INDEX IF NOT EXISTS price_list_versions_one_draft
  ON price_list_versions (price_list_id)
  WHERE status = 'draft';
CREATE INDEX IF NOT EXISTS price_list_versions_list_status_idx
  ON price_list_versions (price_list_id, status);

ALTER TABLE price_lists
  DROP CONSTRAINT IF EXISTS price_lists_active_version_id_fkey;
ALTER TABLE price_lists
  ADD CONSTRAINT price_lists_active_version_id_fkey
  FOREIGN KEY (active_version_id) REFERENCES price_list_versions(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION price_list_versions_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND OLD.status = 'published' THEN
    RAISE EXCEPTION 'Published price list versions cannot be deleted';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'published' THEN
    RAISE EXCEPTION 'Published price list versions are immutable';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'draft' AND NEW.status = 'published' THEN
    IF NEW.document IS DISTINCT FROM OLD.document THEN
      RAISE EXCEPTION 'Publishing must not modify the draft document';
    END IF;
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS price_list_versions_guard ON price_list_versions;
CREATE TRIGGER price_list_versions_guard
  BEFORE UPDATE OR DELETE ON price_list_versions
  FOR EACH ROW EXECUTE FUNCTION price_list_versions_guard();

CREATE TABLE IF NOT EXISTS pricing_bank_accounts (
  id uuid PRIMARY KEY DEFAULT luma_uuidv7(),
  bank_name text NOT NULL,
  account_name text NOT NULL,
  account_number text NOT NULL,
  branch text NOT NULL DEFAULT '',
  instructions text NOT NULL DEFAULT '',
  active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pricing_bank_accounts_sort_idx
  ON pricing_bank_accounts (sort_order, created_at);

CREATE TABLE IF NOT EXISTS pricing_designer_grants (
  id uuid PRIMARY KEY DEFAULT luma_uuidv7(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  can_view_prices boolean NOT NULL DEFAULT true,
  granted_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS pricing_designer_grants_user_unique
  ON pricing_designer_grants (user_id);

COMMENT ON TABLE price_lists IS 'Versioned price lists; active_version_id points at the published version used for quotes.';
COMMENT ON TABLE price_list_versions IS 'Immutable published price list documents plus at most one editable draft per list.';
COMMENT ON TABLE pricing_bank_accounts IS 'Manual bank-transfer accounts shown to customers on checkout/tracking.';
COMMENT ON TABLE pricing_designer_grants IS 'Admin grant allowing a designer read-only access to pricing administration.';
