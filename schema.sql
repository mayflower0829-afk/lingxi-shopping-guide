-- 灵犀导购 · 私有应用表（function_backend，RLS 由平台固定为私有）。
-- 访客身份为应用自有的匿名 cookie UUID；所有读写在 Function 内以 visitor_id 谓词隔离。
CREATE TABLE app.visitors (
  visitor_id text PRIMARY KEY,
  count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE app.replays (
  visitor_id text NOT NULL,
  request_id text NOT NULL,
  retrieval jsonb NOT NULL,
  answer_full text NOT NULL DEFAULT '',
  usage_json jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (visitor_id, request_id)
);
--  durable coordinator：lock 字段(holder/seq/expires_at) + 持久记录(record)。
--  seq 为 fencing token：每次受保护写自增，条件更新 eq(holder)+eq(seq) 防止过期 worker 覆盖后继。
CREATE TABLE app.coord (
  key text PRIMARY KEY,
  holder text,
  seq integer NOT NULL DEFAULT 0,
  expires_at timestamptz,
  record jsonb
);
CREATE TABLE app.conversations (
  visitor_id text PRIMARY KEY,
  session_id text NOT NULL,
  agent_id text NOT NULL,
  agent_version integer NOT NULL,
  env_id text NOT NULL,
  last_event_id text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE app.intents (
  visitor_id text NOT NULL,
  request_id text NOT NULL,
  state text NOT NULL,
  session_id text,
  event_ids jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (visitor_id, request_id)
);
-- 多轮会话状态：跨轮合并后的筛选条件 + 上一问，按 visitor+store 隔离。
CREATE TABLE app.sessions (
  visitor_id text NOT NULL,
  store text NOT NULL,
  filters jsonb NOT NULL,
  query text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (visitor_id, store)
);