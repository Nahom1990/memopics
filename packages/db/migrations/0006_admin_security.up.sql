-- Phase 5B-1: admin/designer authentication, recovery and audit support.
-- Existing customer sessions keep working; the new columns are additive.

ALTER TABLE users ADD COLUMN last_sign_in_at timestamptz;
ALTER TABLE users ADD COLUMN disabled_at timestamptz;

ALTER TABLE sessions ADD COLUMN last_seen_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE sessions ADD COLUMN two_factor_verified_at timestamptz;
ALTER TABLE sessions ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();

CREATE TABLE two_factor_recovery_codes (
  id uuid PRIMARY KEY DEFAULT luma_uuidv7(),
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  code_hash text NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX two_factor_recovery_codes_hash_unique
  ON two_factor_recovery_codes (user_id, code_hash);
CREATE INDEX two_factor_recovery_codes_user_id_idx
  ON two_factor_recovery_codes (user_id);

CREATE TABLE admin_setup_tokens (
  id uuid PRIMARY KEY DEFAULT luma_uuidv7(),
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX admin_setup_tokens_user_id_idx ON admin_setup_tokens (user_id);
CREATE INDEX admin_setup_tokens_expires_at_idx ON admin_setup_tokens (expires_at);

CREATE TABLE admin_invitations (
  id uuid PRIMARY KEY DEFAULT luma_uuidv7(),
  email text NOT NULL,
  role user_role NOT NULL,
  token_hash text NOT NULL UNIQUE,
  invited_by uuid REFERENCES users (id) ON DELETE SET NULL,
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  accepted_by uuid REFERENCES users (id) ON DELETE SET NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX admin_invitations_email_idx ON admin_invitations (lower(email));
CREATE INDEX admin_invitations_expires_at_idx ON admin_invitations (expires_at);

CREATE TABLE auth_attempts (
  identifier text PRIMARY KEY,
  failure_count integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  last_failure_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auth_attempts_locked_until_idx ON auth_attempts (locked_until);
