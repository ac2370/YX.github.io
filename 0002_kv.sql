-- =========================================================================
-- 0002_kv.sql
-- 身份 / 常规设置 / 城市天气等标量整包
-- 说明：value 存 JSON 字符串；一个业务整包对应一条（identity / settings / cfg）。
--       updated_at 用于最后写入者优先；deleted = 1 是软删。
-- =========================================================================

CREATE TABLE IF NOT EXISTS kv (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL DEFAULT 0,
  deleted    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_kv_updated ON kv(updated_at);
