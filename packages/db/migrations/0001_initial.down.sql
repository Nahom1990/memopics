DROP TABLE IF EXISTS audit_log;
DROP TABLE IF EXISTS idempotency_keys;
DROP TABLE IF EXISTS files;
DROP TABLE IF EXISTS projects;
DROP TABLE IF EXISTS site_settings;
DROP TABLE IF EXISTS template_groups;
DROP TABLE IF EXISTS templates;
DROP TABLE IF EXISTS themes;
DROP TABLE IF EXISTS series;
DROP TABLE IF EXISTS catalog_groups;
DROP TABLE IF EXISTS guest_sessions;
DROP TABLE IF EXISTS verification_tokens;
DROP TABLE IF EXISTS sessions;
DROP TABLE IF EXISTS accounts;
DROP TABLE IF EXISTS users;

DROP TYPE IF EXISTS file_status;
DROP TYPE IF EXISTS project_status;
DROP TYPE IF EXISTS template_status;
DROP TYPE IF EXISTS catalog_group_kind;
DROP TYPE IF EXISTS user_role;

DROP FUNCTION IF EXISTS luma_uuidv7();
