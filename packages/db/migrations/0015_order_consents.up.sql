CREATE TABLE IF NOT EXISTS order_consents (
  id uuid PRIMARY KEY DEFAULT luma_uuidv7(),
  order_id uuid NOT NULL UNIQUE REFERENCES orders(id) ON DELETE RESTRICT,
  text_version text NOT NULL,
  privacy_page_version text NOT NULL,
  consent_text text NOT NULL,
  ip_hash text,
  user_agent_summary text NOT NULL DEFAULT '',
  shown_at timestamptz NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT order_consents_text_version_nonempty CHECK (length(trim(text_version)) > 0),
  CONSTRAINT order_consents_privacy_version_nonempty CHECK (length(trim(privacy_page_version)) > 0),
  CONSTRAINT order_consents_consent_text_nonempty CHECK (length(trim(consent_text)) > 0)
);
CREATE INDEX IF NOT EXISTS order_consents_order_idx ON order_consents (order_id);
CREATE TRIGGER order_consents_immutable
  BEFORE UPDATE OR DELETE ON order_consents
  FOR EACH ROW EXECUTE FUNCTION luma_order_snapshot_immutable();
