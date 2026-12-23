ALTER TABLE template_versions
  ADD COLUMN IF NOT EXISTS base_size_id text,
  ADD COLUMN IF NOT EXISTS variants jsonb NOT NULL DEFAULT '{}'::jsonb;

UPDATE template_versions
SET base_size_id = COALESCE(NULLIF(document #>> '{product,size}', ''), '20x20')
WHERE base_size_id IS NULL;

ALTER TABLE template_versions
  ALTER COLUMN base_size_id SET DEFAULT '20x20',
  ALTER COLUMN base_size_id SET NOT NULL;

ALTER TABLE templates
  ADD COLUMN IF NOT EXISTS offer_auto_adapted_sizes boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN template_versions.base_size_id IS 'Catalog size key of the base template document.';
COMMENT ON COLUMN template_versions.variants IS 'Published/draft size variants with status and page adaptation metadata.';
COMMENT ON COLUMN templates.offer_auto_adapted_sizes IS 'Admin opt-in to offer auto-adapted variants; off by default.';
