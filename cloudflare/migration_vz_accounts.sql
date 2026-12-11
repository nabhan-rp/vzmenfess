-- Incremental D1 Migration: Legacy Auth0 -> Akun VZ (accounts.vz.gay)
-- Safe for live production databases: preserves `auth0_sub` PRIMARY KEY and all historical
-- menfess_posts, qa_messages, custom_triggers, and private_links without breaking any user data.
-- Apply via: npx wrangler d1 execute vz_menfess_db --remote --file=./cloudflare/migration_vz_accounts.sql

ALTER TABLE sso_profiles ADD COLUMN vz_sub TEXT DEFAULT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_sso_profiles_vz_sub
  ON sso_profiles (vz_sub) WHERE vz_sub IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_sso_profiles_email_hash
  ON sso_profiles (email_hash);
