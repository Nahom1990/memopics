-- 0001 initial schema: identity, guest sessions, catalog, site settings, stubs.
-- UUIDv7 has no built-in PostgreSQL function in 16; generate the 48-bit timestamp
-- prefix in PL/pgSQL and fill the rest with random bytes.

CREATE OR REPLACE FUNCTION luma_uuidv7() RETURNS uuid
LANGUAGE plpgsql
VOLATILE
AS $$
DECLARE
  unix_ts_ms bigint;
  bytes bytea;
BEGIN
  unix_ts_ms := floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint;
  bytes := substring(int8send(unix_ts_ms) from 3 for 6)
    || substring(uuid_send(gen_random_uuid()) from 7 for 10);
  bytes := set_byte(bytes, 6, (get_byte(bytes, 6) & 15) | 112);
  bytes := set_byte(bytes, 8, (get_byte(bytes, 8) & 63) | 128);
  RETURN encode(bytes, 'hex')::uuid;
END;
$$;

CREATE TYPE user_role AS ENUM ('customer', 'designer', 'admin');
CREATE TYPE catalog_group_kind AS ENUM ('group', 'subgroup');
CREATE TYPE template_status AS ENUM ('draft', 'published', 'archived');
CREATE TYPE project_status AS ENUM ('draft', 'archived');
CREATE TYPE file_status AS ENUM ('pending', 'ready', 'failed');

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT luma_uuidv7(),
  name text,
  email text NOT NULL,
  email_verified timestamptz,
  image text,
  role user_role NOT NULL DEFAULT 'customer',
  two_factor_enabled boolean NOT NULL DEFAULT false,
  two_factor_secret text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_unique ON users (email);

CREATE TABLE accounts (
  id uuid PRIMARY KEY DEFAULT luma_uuidv7(),
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  type text NOT NULL,
  provider text NOT NULL,
  provider_account_id text NOT NULL,
  refresh_token text,
  access_token text,
  expires_at integer,
  token_type text,
  scope text,
  id_token text,
  session_state text
);
CREATE UNIQUE INDEX accounts_provider_account_unique
  ON accounts (provider, provider_account_id);
CREATE INDEX accounts_user_id_idx ON accounts (user_id);

CREATE TABLE sessions (
  session_token text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  expires timestamptz NOT NULL
);
CREATE INDEX sessions_user_id_idx ON sessions (user_id);

CREATE TABLE verification_tokens (
  identifier text NOT NULL,
  token text NOT NULL,
  expires timestamptz NOT NULL,
  PRIMARY KEY (identifier, token)
);

CREATE TABLE guest_sessions (
  id uuid PRIMARY KEY DEFAULT luma_uuidv7(),
  token_hash text NOT NULL,
  user_id uuid REFERENCES users (id) ON DELETE SET NULL,
  expires_at timestamptz NOT NULL,
  claimed_at timestamptz,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX guest_sessions_token_hash_unique ON guest_sessions (token_hash);
CREATE INDEX guest_sessions_user_id_idx ON guest_sessions (user_id);
CREATE INDEX guest_sessions_expires_at_idx ON guest_sessions (expires_at);

CREATE TABLE catalog_groups (
  id uuid PRIMARY KEY DEFAULT luma_uuidv7(),
  key text NOT NULL,
  slug text NOT NULL,
  name text NOT NULL,
  description text,
  kind catalog_group_kind NOT NULL DEFAULT 'group',
  parent_id uuid REFERENCES catalog_groups (id) ON DELETE SET NULL,
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX catalog_groups_key_unique ON catalog_groups (key);
CREATE UNIQUE INDEX catalog_groups_slug_unique ON catalog_groups (slug);
CREATE INDEX catalog_groups_parent_id_idx ON catalog_groups (parent_id);

CREATE TABLE series (
  id uuid PRIMARY KEY DEFAULT luma_uuidv7(),
  key text NOT NULL,
  slug text NOT NULL,
  name text NOT NULL,
  description text,
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  hero_image_url text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX series_key_unique ON series (key);
CREATE UNIQUE INDEX series_slug_unique ON series (slug);

CREATE TABLE themes (
  id uuid PRIMARY KEY DEFAULT luma_uuidv7(),
  key text NOT NULL,
  slug text NOT NULL,
  name text NOT NULL,
  description text,
  palette jsonb NOT NULL DEFAULT '{}'::jsonb,
  font_pairing jsonb NOT NULL DEFAULT '{}'::jsonb,
  background_set jsonb NOT NULL DEFAULT '[]'::jsonb,
  sticker_set jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX themes_key_unique ON themes (key);
CREATE UNIQUE INDEX themes_slug_unique ON themes (slug);

CREATE TABLE templates (
  id uuid PRIMARY KEY DEFAULT luma_uuidv7(),
  key text NOT NULL,
  slug text NOT NULL,
  series_id uuid NOT NULL REFERENCES series (id) ON DELETE RESTRICT,
  theme_id uuid REFERENCES themes (id) ON DELETE SET NULL,
  name text NOT NULL,
  description text,
  cover_image_url text NOT NULL,
  price_from_minor integer NOT NULL,
  currency char(3) NOT NULL DEFAULT 'ETB',
  status template_status NOT NULL DEFAULT 'published',
  is_custom boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT templates_price_nonnegative CHECK (price_from_minor >= 0)
);
CREATE UNIQUE INDEX templates_key_unique ON templates (key);
CREATE UNIQUE INDEX templates_slug_unique ON templates (slug);
CREATE INDEX templates_series_id_idx ON templates (series_id);
CREATE INDEX templates_status_sort_idx ON templates (status, sort_order);

CREATE TABLE template_groups (
  template_id uuid NOT NULL REFERENCES templates (id) ON DELETE CASCADE,
  group_id uuid NOT NULL REFERENCES catalog_groups (id) ON DELETE CASCADE,
  is_primary boolean NOT NULL DEFAULT false,
  PRIMARY KEY (template_id, group_id)
);
CREATE INDEX template_groups_group_id_idx ON template_groups (group_id);

CREATE TABLE site_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  description text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE projects (
  id uuid PRIMARY KEY DEFAULT luma_uuidv7(),
  user_id uuid REFERENCES users (id) ON DELETE SET NULL,
  guest_session_id uuid REFERENCES guest_sessions (id) ON DELETE SET NULL,
  template_id uuid REFERENCES templates (id) ON DELETE SET NULL,
  title text NOT NULL,
  status project_status NOT NULL DEFAULT 'draft',
  product_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT projects_owner_check CHECK (user_id IS NOT NULL OR guest_session_id IS NOT NULL)
);
CREATE INDEX projects_user_id_idx ON projects (user_id);
CREATE INDEX projects_guest_session_id_idx ON projects (guest_session_id);

CREATE TABLE files (
  id uuid PRIMARY KEY DEFAULT luma_uuidv7(),
  project_id uuid REFERENCES projects (id) ON DELETE CASCADE,
  user_id uuid REFERENCES users (id) ON DELETE SET NULL,
  guest_session_id uuid REFERENCES guest_sessions (id) ON DELETE SET NULL,
  bucket text NOT NULL,
  object_key text NOT NULL,
  mime_type text NOT NULL,
  size_bytes bigint NOT NULL,
  checksum text,
  status file_status NOT NULL DEFAULT 'pending',
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT files_size_nonnegative CHECK (size_bytes >= 0)
);
CREATE UNIQUE INDEX files_bucket_object_key_unique ON files (bucket, object_key);
CREATE INDEX files_project_id_idx ON files (project_id);

CREATE TABLE idempotency_keys (
  id uuid PRIMARY KEY DEFAULT luma_uuidv7(),
  key text NOT NULL,
  scope text NOT NULL,
  request_hash text NOT NULL,
  response_status integer,
  response_body jsonb,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX idempotency_keys_key_scope_unique ON idempotency_keys (key, scope);
CREATE INDEX idempotency_keys_expires_at_idx ON idempotency_keys (expires_at);

CREATE TABLE audit_log (
  id uuid PRIMARY KEY DEFAULT luma_uuidv7(),
  actor_user_id uuid REFERENCES users (id) ON DELETE SET NULL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_actor_user_id_idx ON audit_log (actor_user_id);
CREATE INDEX audit_log_entity_idx ON audit_log (entity_type, entity_id);
CREATE INDEX audit_log_created_at_idx ON audit_log (created_at);
