-- Incremental D1 migration for existing live vz_menfess_db databases
-- Apply via: npx wrangler d1 execute vz_menfess_db --remote --file=./cloudflare/migration_custom_triggers.sql

CREATE TABLE IF NOT EXISTS custom_triggers (
  canonical_word TEXT PRIMARY KEY,
  bang_position TEXT NOT NULL DEFAULT 'suffix' CHECK (bang_position IN ('prefix', 'suffix')),
  display_tag TEXT NOT NULL,
  owner_handle TEXT NOT NULL,
  usage_scope TEXT NOT NULL DEFAULT 'private' CHECK (usage_scope IN ('private', 'shared', 'public')),
  shared_handles_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_custom_triggers_scope_owner
  ON custom_triggers (usage_scope, owner_handle, created_at DESC);

ALTER TABLE menfess_posts ADD COLUMN audience_scope TEXT NOT NULL DEFAULT 'everyone';
ALTER TABLE menfess_posts ADD COLUMN audience_handles_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE menfess_posts ADD COLUMN author_sso_handle TEXT DEFAULT NULL;
