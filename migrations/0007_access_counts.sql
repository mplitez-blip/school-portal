-- Track file download and link open counts for Most Accessed ranking

ALTER TABLE resources ADD COLUMN access_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE resources ADD COLUMN last_accessed_at TEXT;

CREATE INDEX IF NOT EXISTS idx_resources_access_count ON resources(access_count DESC, is_pinned DESC, updated_at DESC);
