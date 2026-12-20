ALTER TABLE templates DROP COLUMN IF EXISTS offer_auto_adapted_sizes;
ALTER TABLE template_versions
  DROP COLUMN IF EXISTS variants,
  DROP COLUMN IF EXISTS base_size_id;
