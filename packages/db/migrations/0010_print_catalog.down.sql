ALTER TABLE project_product_configs
  DROP COLUMN IF EXISTS production_snapshot,
  DROP COLUMN IF EXISTS size_snapshot;
DROP INDEX IF EXISTS print_combinations_unique;
DROP TABLE IF EXISTS print_combinations;
DROP TABLE IF EXISTS print_equipment;
DROP TABLE IF EXISTS print_sizes;
