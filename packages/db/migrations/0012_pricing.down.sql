DROP TABLE IF EXISTS pricing_designer_grants;
DROP TABLE IF EXISTS pricing_bank_accounts;
DROP TRIGGER IF EXISTS price_list_versions_guard ON price_list_versions;
DROP FUNCTION IF EXISTS price_list_versions_guard();
ALTER TABLE IF EXISTS price_lists DROP CONSTRAINT IF EXISTS price_lists_active_version_id_fkey;
DROP TABLE IF EXISTS price_list_versions;
DROP TABLE IF EXISTS price_lists;
