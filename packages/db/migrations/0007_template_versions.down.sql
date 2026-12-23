DROP TABLE IF EXISTS template_assets;
DROP INDEX IF EXISTS projects_template_version_id_idx;
ALTER TABLE projects DROP COLUMN IF EXISTS template_version_id;
DROP TABLE IF EXISTS template_versions;
DROP TYPE IF EXISTS template_asset_kind;
DROP TYPE IF EXISTS template_version_status;
