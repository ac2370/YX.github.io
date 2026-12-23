-- =========================================================================
-- 0001_chat_memory.sql
-- 聊天原话 / 联系人 / 记忆单元 / 事件盒
-- 说明：业务主键都由前端生成（id），updated_at 用于最后写入者优先；
--       deleted = 1 是软删，只为让别的设备知道「这条没了」，不真删。
-- =========================================================================

CREATE TABLE IF NOT EXISTS contacts (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL DEFAULT '',
  note        TEXT NOT NULL DEFAULT '',
  avatar      TEXT NOT NULL DEFAULT '',
  persona     TEXT NOT NULL DEFAULT '',
  personality TEXT NOT NULL DEFAULT '',
  meta        TEXT NOT NULL DEFAULT '{}',
  updated_at  INTEGER NOT NULL DEFAULT 0,
  deleted     INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_contacts_updated ON contacts(updated_at);

CREATE TABLE IF NOT EXISTS messages (
  id         TEXT PRIMARY KEY,
  contact_id TEXT NOT NULL,
  role       TEXT NOT NULL DEFAULT 'me',
  type       TEXT NOT NULL DEFAULT 'text',
  body       TEXT NOT NULL DEFAULT '',
  ts         INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0,
  deleted    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_messages_contact_ts ON messages(contact_id, ts);
CREATE INDEX IF NOT EXISTS idx_messages_updated ON messages(updated_at);

CREATE TABLE IF NOT EXISTS memory_units (
  id         TEXT PRIMARY KEY,
  contact_id TEXT NOT NULL,
  kind       TEXT NOT NULL DEFAULT '',
  day        TEXT NOT NULL DEFAULT '',
  text       TEXT NOT NULL DEFAULT '',
  key        TEXT NOT NULL DEFAULT '',
  importance INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL DEFAULT 0,
  links      TEXT NOT NULL DEFAULT '[]',
  source     TEXT NOT NULL DEFAULT '',
  diary_id   TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0,
  last_seen  INTEGER NOT NULL DEFAULT 0,
  seen       INTEGER NOT NULL DEFAULT 0,
  deleted    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_memory_contact ON memory_units(contact_id, day);
CREATE INDEX IF NOT EXISTS idx_memory_updated ON memory_units(updated_at);

CREATE TABLE IF NOT EXISTS events (
  id         TEXT PRIMARY KEY,
  contact_id TEXT NOT NULL,
  day        TEXT NOT NULL DEFAULT '',
  title      TEXT NOT NULL DEFAULT '',
  summary    TEXT NOT NULL DEFAULT '',
  refs       TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0,
  deleted    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_events_contact_day ON events(contact_id, day);
CREATE INDEX IF NOT EXISTS idx_events_updated ON events(updated_at);
