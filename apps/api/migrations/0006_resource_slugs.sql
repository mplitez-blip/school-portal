-- Add vanity slug column for clean title-based file download links

ALTER TABLE resources ADD COLUMN slug TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_resources_slug ON resources(slug) WHERE slug IS NOT NULL;
