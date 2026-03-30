-- Part 3 agent persistence — sessions, turns, messages, tools, TCRC, referral, memory.
-- Apply with: npm run db:migrate
-- `chat_sessions` must exist (`003_postgres_metadata.sql`).

CREATE TABLE agent_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID UNIQUE REFERENCES chat_sessions (session_id) ON DELETE RESTRICT,
  system_type TEXT NOT NULL CHECK (system_type IN ('stateless_v1', 'stateful_v2')),
  user_id TEXT,
  session_company_scope UUID[] NOT NULL DEFAULT '{}'::uuid[],
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'closed')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX idx_agent_sessions_started ON agent_sessions (started_at DESC);
CREATE INDEX idx_agent_sessions_user_started ON agent_sessions (user_id, started_at DESC);

CREATE TABLE agent_turns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_session_id UUID NOT NULL REFERENCES agent_sessions (id) ON DELETE CASCADE,
  turn_index INT NOT NULL,
  user_message TEXT NOT NULL,
  user_message_ts TIMESTAMPTZ NOT NULL,
  assistant_response TEXT,
  final_status TEXT NOT NULL DEFAULT 'running' CHECK (final_status IN ('running', 'succeeded', 'needs_clarification', 'failed')),
  trace_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (agent_session_id, turn_index)
);

CREATE INDEX idx_agent_turns_session_created ON agent_turns (agent_session_id, created_at DESC);

CREATE TABLE agent_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_session_id UUID NOT NULL REFERENCES agent_sessions (id) ON DELETE CASCADE,
  turn_id UUID REFERENCES agent_turns (id) ON DELETE SET NULL,
  turn_index INT,
  role TEXT NOT NULL,
  agent_name TEXT,
  content TEXT NOT NULL,
  content_summary TEXT,
  ts TIMESTAMPTZ NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_agent_messages_session_ts ON agent_messages (agent_session_id, ts);
CREATE INDEX idx_agent_messages_turn ON agent_messages (agent_session_id, turn_index);

CREATE TABLE tool_calls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_session_id UUID NOT NULL REFERENCES agent_sessions (id) ON DELETE CASCADE,
  turn_id UUID REFERENCES agent_turns (id) ON DELETE SET NULL,
  tool_name TEXT NOT NULL,
  tool_input JSONB NOT NULL DEFAULT '{}'::jsonb,
  tool_output_raw JSONB,
  tool_output_summary JSONB,
  status TEXT NOT NULL DEFAULT 'ok' CHECK (status IN ('ok', 'error')),
  duration_ms INT,
  error JSONB,
  session_company_scope UUID[] NOT NULL DEFAULT '{}'::uuid[],
  ts TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_tool_calls_session_ts ON tool_calls (agent_session_id, ts);
CREATE INDEX idx_tool_calls_turn ON tool_calls (agent_session_id, turn_id);

CREATE TABLE tool_result_cache_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_session_id UUID NOT NULL REFERENCES agent_sessions (id) ON DELETE CASCADE,
  turn_id UUID REFERENCES agent_turns (id) ON DELETE SET NULL,
  source_tool_call_id UUID REFERENCES tool_calls (id) ON DELETE SET NULL,
  result_type TEXT NOT NULL,
  raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  summary_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  shape_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  ttl_expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_tcrc_entries_session_created ON tool_result_cache_entries (agent_session_id, created_at DESC);
CREATE INDEX idx_tcrc_entries_turn ON tool_result_cache_entries (agent_session_id, turn_id);

CREATE TABLE tool_result_cache_ops (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_session_id UUID NOT NULL REFERENCES agent_sessions (id) ON DELETE CASCADE,
  turn_id UUID REFERENCES agent_turns (id) ON DELETE SET NULL,
  op_type TEXT NOT NULL,
  input_result_ids UUID[] NOT NULL DEFAULT '{}'::uuid[],
  output_result_id UUID NOT NULL REFERENCES tool_result_cache_entries (id) ON DELETE CASCADE,
  op_spec JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_tcrc_ops_session_created ON tool_result_cache_ops (agent_session_id, created_at DESC);
CREATE INDEX idx_tcrc_ops_output ON tool_result_cache_ops (output_result_id);

CREATE TABLE referral_cache_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_session_id UUID NOT NULL REFERENCES agent_sessions (id) ON DELETE CASCADE,
  turn_id UUID REFERENCES agent_turns (id) ON DELETE SET NULL,
  reference_text TEXT NOT NULL,
  resolved_type TEXT NOT NULL,
  resolved_id UUID NOT NULL,
  confidence NUMERIC(4, 3),
  resolution_rationale TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX idx_referral_cache_session_phrase
  ON referral_cache_entries (agent_session_id, reference_text);

CREATE INDEX idx_referral_cache_session_created ON referral_cache_entries (agent_session_id, created_at DESC);

CREATE TABLE procedural_memories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  version INT NOT NULL,
  content TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (name, version)
);

CREATE INDEX idx_procedural_memories_active ON procedural_memories (name, is_active) WHERE is_active = true;

CREATE TABLE session_summaries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_session_id UUID NOT NULL REFERENCES agent_sessions (id) ON DELETE CASCADE,
  turn_index_start INT NOT NULL,
  turn_index_end INT NOT NULL,
  summary_text TEXT NOT NULL,
  summary_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_session_summaries_session_created ON session_summaries (agent_session_id, created_at DESC);

CREATE TABLE semantic_memories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_session_id UUID NOT NULL REFERENCES agent_sessions (id) ON DELETE CASCADE,
  fact_text TEXT NOT NULL,
  fact_type TEXT,
  confidence NUMERIC(4, 3),
  source_summary_id UUID REFERENCES session_summaries (id) ON DELETE SET NULL,
  embedding DOUBLE PRECISION[],
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  last_accessed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_semantic_memories_session_created ON semantic_memories (agent_session_id, created_at DESC);
