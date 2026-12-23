DROP TABLE IF EXISTS auth_attempts;
DROP TABLE IF EXISTS admin_invitations;
DROP TABLE IF EXISTS admin_setup_tokens;
DROP TABLE IF EXISTS two_factor_recovery_codes;

ALTER TABLE sessions DROP COLUMN IF EXISTS created_at;
ALTER TABLE sessions DROP COLUMN IF EXISTS two_factor_verified_at;
ALTER TABLE sessions DROP COLUMN IF EXISTS last_seen_at;

ALTER TABLE users DROP COLUMN IF EXISTS disabled_at;
ALTER TABLE users DROP COLUMN IF EXISTS last_sign_in_at;
