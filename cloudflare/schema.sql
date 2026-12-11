-- Cloudflare D1 Schema for VZ Menfess (menfess.vz.gay)
-- Apply via: npx wrangler d1 execute vz_menfess_db --remote --file=./cloudflare/schema.sql

CREATE TABLE IF NOT EXISTS menfess_posts (
  id TEXT PRIMARY KEY,
  mode TEXT NOT NULL CHECK (mode IN ('anon_to_anon', 'anon_to_user', 'user_to_anon', 'user_to_user')),
  sender_handle TEXT DEFAULT NULL,
  sender_hash TEXT NOT NULL,
  recipient_handle TEXT DEFAULT NULL,
  trigger_tag TEXT NOT NULL DEFAULT 'fess!',
  body TEXT NOT NULL,
  media_url TEXT DEFAULT NULL,
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'scheduled', 'hidden')),
  scheduled_at TEXT DEFAULT NULL,
  likes_count INTEGER NOT NULL DEFAULT 0,
  audience_scope TEXT NOT NULL DEFAULT 'everyone' CHECK (audience_scope IN ('everyone', 'trigger_circle', 'specific_users', 'owner_only')),
  audience_handles_json TEXT NOT NULL DEFAULT '[]',
  author_sso_handle TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_menfess_posts_status_created
  ON menfess_posts (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_menfess_posts_scheduled
  ON menfess_posts (status, scheduled_at ASC);

CREATE TABLE IF NOT EXISTS menfess_replies (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL,
  parent_reply_id TEXT DEFAULT NULL,
  is_anonymous INTEGER NOT NULL DEFAULT 1,
  author_handle TEXT DEFAULT NULL,
  sender_hash TEXT NOT NULL,
  body TEXT NOT NULL,
  likes_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (post_id) REFERENCES menfess_posts(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_menfess_replies_post
  ON menfess_replies (post_id, created_at ASC);

CREATE TABLE IF NOT EXISTS qa_messages (
  id TEXT PRIMARY KEY,
  pool TEXT NOT NULL CHECK (pool IN ('random', 'personal')),
  mode TEXT NOT NULL CHECK (mode IN ('anon_to_anon', 'anon_to_user', 'user_to_anon', 'user_to_user')),
  sender_handle TEXT DEFAULT NULL,
  sender_hash TEXT NOT NULL,
  recipient_handle TEXT DEFAULT NULL,
  question TEXT NOT NULL,
  answer TEXT DEFAULT NULL,
  answered_by TEXT DEFAULT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'answered', 'scheduled', 'hidden')),
  scheduled_at TEXT DEFAULT NULL,
  cross_posted_id TEXT DEFAULT NULL,
  answered_at TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_qa_messages_pool_recipient
  ON qa_messages (pool, recipient_handle, created_at DESC);

CREATE TABLE IF NOT EXISTS chat_rooms (
  slug TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'community',
  description_id TEXT NOT NULL,
  description_en TEXT NOT NULL,
  slow_mode_seconds INTEGER NOT NULL DEFAULT 3,
  created_by TEXT DEFAULT 'system',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id TEXT PRIMARY KEY,
  room_slug TEXT NOT NULL,
  is_anonymous INTEGER NOT NULL DEFAULT 1,
  author_alias TEXT NOT NULL,
  author_handle TEXT DEFAULT NULL,
  sender_hash TEXT NOT NULL,
  body TEXT NOT NULL,
  reply_to_id TEXT DEFAULT NULL,
  reply_to_author TEXT DEFAULT NULL,
  reply_to_excerpt TEXT DEFAULT NULL,
  reactions_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (room_slug) REFERENCES chat_rooms(slug) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_chat_messages_room_created
  ON chat_messages (room_slug, created_at ASC);

-- Default thematic chat channels
INSERT OR IGNORE INTO chat_rooms (slug, name, category, description_id, description_en, slow_mode_seconds, created_by) VALUES
  ('lobi-anonim', 'lobi-anonim', 'community', 'Ruang sapa santai untuk semua pengunjung menfess.vz.gay tanpa wajib login.', 'Open lounge for all menfess.vz.gay visitors with no sign-in required.', 2, 'system'),
  ('curhat-malam', 'curhat-malam', 'community', 'Ruang cerita tenang dan saling mendukung dengan moderasi keselamatan aktif.', 'Calm late-night sharing and mutual support channel with active safety filters.', 5, 'system'),
  ('tanya-apa-aja', 'tanya-apa-aja', 'community', 'Lempar pertanyaan singkat, saran kuliah, karier, atau opini santai secara anonim.', 'Ask quick questions on study, career, or everyday life anonymously.', 3, 'system'),
  ('diskusi-vz', 'diskusi-vz', 'ecosystem', 'Diskusi seputar layanan ekosistem vz.gay: VZ Desk, Links, Games, Builder & ide fitur.', 'Discuss vz.gay ecosystem apps: VZ Desk, Links, Games, Builder & feature ideas.', 3, 'system'),
  ('musik-dan-film', 'musik-dan-film', 'ecosystem', 'Rekomendasi lagu, film, buku, atau karya kreatif komunitas hari ini.', 'Share music, movie, book recommendations, and creative picks.', 3, 'system'),
  ('random-santuy', 'random-santuy', 'ecosystem', 'Obrolan bebas bertema ringan ala komunitas Republik Jomokerto.', 'Lighthearted open banter inspired by the Republik Jomokerto community.', 2, 'system');

-- Private Shareable Links (/q/$slug, /m/$slug, /c/$slug, /k/$slug)
-- Zero creator SSO identity stored in plaintext; owner_sso_hash & manage_key_hash are one-way SHA-256 hashes.
CREATE TABLE IF NOT EXISTS private_links (
  slug TEXT PRIMARY KEY,
  module_type TEXT NOT NULL CHECK (module_type IN ('qa', 'menfess', 'chat', 'card_prompt')),
  title TEXT NOT NULL,
  prompt TEXT NOT NULL,
  display_alias TEXT NOT NULL DEFAULT 'Pemilik Link',
  visibility TEXT NOT NULL DEFAULT 'owner_only' CHECK (visibility IN ('owner_only', 'answered_public', 'link_holders')),
  pin_hash TEXT DEFAULT NULL,
  manage_key_hash TEXT NOT NULL,
  owner_sso_hash TEXT DEFAULT NULL,
  expires_at TEXT DEFAULT NULL,
  is_closed INTEGER NOT NULL DEFAULT 0,
  slow_mode_seconds INTEGER NOT NULL DEFAULT 3,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_private_links_owner_sso
  ON private_links (owner_sso_hash, created_at DESC);

CREATE TABLE IF NOT EXISTS private_link_items (
  id TEXT PRIMARY KEY,
  link_slug TEXT NOT NULL,
  parent_id TEXT DEFAULT NULL,
  sender_alias TEXT NOT NULL DEFAULT 'Anonim',
  sender_hash TEXT NOT NULL,
  trigger_tag TEXT DEFAULT NULL,
  body TEXT NOT NULL,
  media_url TEXT DEFAULT NULL,
  owner_reply TEXT DEFAULT NULL,
  owner_replied_at TEXT DEFAULT NULL,
  is_published INTEGER NOT NULL DEFAULT 0,
  is_hidden INTEGER NOT NULL DEFAULT 0,
  scheduled_at TEXT DEFAULT NULL,
  reply_to_id TEXT DEFAULT NULL,
  reply_to_author TEXT DEFAULT NULL,
  reply_to_excerpt TEXT DEFAULT NULL,
  likes_count INTEGER NOT NULL DEFAULT 0,
  reactions_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (link_slug) REFERENCES private_links(slug) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_private_link_items_slug_created
  ON private_link_items (link_slug, created_at DESC);

-- Reserved Custom Trigger Words (!word or word!) owned by VZ SSO users
-- Uniqueness is enforced strictly on canonical_word (3-63 chars), regardless of cosmetic ! prefix/suffix.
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

CREATE INDEX IF NOT EXISTS idx_custom_triggers_owner
  ON custom_triggers (owner_handle, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_custom_triggers_scope
  ON custom_triggers (usage_scope, created_at DESC);

-- Verified Akun VZ Profiles (accounts.vz.gay)
-- Keeps `auth0_sub` as PRIMARY KEY for seamless backward compatibility with existing users,
-- while adding optional `vz_sub` so users signing in via accounts.vz.gay stay linked to all
-- historical menfess_posts, qa_messages, custom_triggers, and private_links.
CREATE TABLE IF NOT EXISTS sso_profiles (
  auth0_sub TEXT PRIMARY KEY,
  vz_sub TEXT DEFAULT NULL,
  handle TEXT NOT NULL UNIQUE,
  display_name TEXT DEFAULT NULL,
  email_hash TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_sso_profiles_handle
  ON sso_profiles (handle);

CREATE UNIQUE INDEX IF NOT EXISTS idx_sso_profiles_vz_sub
  ON sso_profiles (vz_sub) WHERE vz_sub IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_sso_profiles_email_hash
  ON sso_profiles (email_hash);

-- Migration helper for existing live D1 databases:
-- 1. If migrating from legacy Auth0 to Akun VZ, run:
--    npx wrangler d1 execute vz_menfess_db --remote --file=./cloudflare/migration_vz_accounts.sql
-- 2. If menfess_posts already existed before custom triggers:
--    ALTER TABLE menfess_posts ADD COLUMN audience_scope TEXT NOT NULL DEFAULT 'everyone';
--    ALTER TABLE menfess_posts ADD COLUMN audience_handles_json TEXT NOT NULL DEFAULT '[]';
--    ALTER TABLE menfess_posts ADD COLUMN author_sso_handle TEXT DEFAULT NULL;

