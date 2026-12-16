-- Track daily downloads & link visits per resource for Admin Analytics charts

CREATE TABLE IF NOT EXISTS resource_access_daily (
  resource_id TEXT NOT NULL,
  access_date TEXT NOT NULL,
  resource_type TEXT NOT NULL CHECK (resource_type IN ('file', 'link')),
  access_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (resource_id, access_date),
  FOREIGN KEY (resource_id) REFERENCES resources(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_resource_access_daily_date
  ON resource_access_daily (access_date, resource_type);

-- Backfill any existing resource access counts onto their last accessed/updated date
INSERT OR IGNORE INTO resource_access_daily (resource_id, access_date, resource_type, access_count)
SELECT
  id,
  substr(COALESCE(last_accessed_at, updated_at), 1, 10),
  type,
  access_count
FROM resources
WHERE COALESCE(access_count, 0) > 0;
