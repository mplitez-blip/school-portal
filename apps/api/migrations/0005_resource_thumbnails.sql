-- Add manual screenshot thumbnail storage metadata to resources

ALTER TABLE resources ADD COLUMN thumbnail_key TEXT;
ALTER TABLE resources ADD COLUMN thumbnail_mime_type TEXT;
