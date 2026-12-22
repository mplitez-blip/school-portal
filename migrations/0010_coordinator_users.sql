-- Add display_name to users for provisioned Coordinator accounts (role = 'coordinator')

ALTER TABLE users ADD COLUMN display_name TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_users_role ON users(role, username);
