-- Phase 10: append-only step events (replay), dead-letter for failed tool payloads, metric views.

CREATE TABLE agent_step_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_session_id UUID NOT NULL REFERENCES agent_sessions (id) ON DELETE CASCADE,
  turn_id UUID REFERENCES agent_turns (id) ON DELETE SET NULL,
  step_index INT NOT NULL DEFAULT 0,
  event_kind TEXT NOT NULL,
  agent_name TEXT,
  prompt_version TEXT,
  detail JSONB NOT NULL DEFAULT '{}'::jsonb,
  latency_ms INT,
  input_tokens INT,
  output_tokens INT,
  correlation_id TEXT,
  session_company_scope UUID[] NOT NULL DEFAULT '{}'::uuid[],
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_agent_step_events_session_created
  ON agent_step_events (agent_session_id, created_at DESC);
CREATE INDEX idx_agent_step_events_turn
  ON agent_step_events (turn_id, step_index);
CREATE INDEX idx_agent_step_events_kind
  ON agent_step_events (event_kind, created_at DESC);

CREATE TABLE agent_tool_dead_letter (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_session_id UUID NOT NULL REFERENCES agent_sessions (id) ON DELETE CASCADE,
  turn_id UUID REFERENCES agent_turns (id) ON DELETE SET NULL,
  tool_name TEXT NOT NULL,
  failure_stage TEXT NOT NULL,
  payload_digest JSONB NOT NULL DEFAULT '{}'::jsonb,
  error_message TEXT,
  error_detail JSONB,
  session_company_scope UUID[] NOT NULL DEFAULT '{}'::uuid[],
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_agent_dead_letter_session_created
  ON agent_tool_dead_letter (agent_session_id, created_at DESC);
CREATE INDEX idx_agent_dead_letter_tool
  ON agent_tool_dead_letter (tool_name, created_at DESC);

-- Append-only: block UPDATE and DELETE on agent_step_events (replay integrity).
CREATE OR REPLACE FUNCTION forbid_agent_step_events_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'agent_step_events is append-only (no UPDATE/DELETE)';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER tr_agent_step_events_append_only
  BEFORE UPDATE OR DELETE ON agent_step_events
  FOR EACH ROW
  EXECUTE PROCEDURE forbid_agent_step_events_mutation();

-- Aggregates for dashboards / on-call (no raw prompts).
CREATE OR REPLACE VIEW v_agent_tool_call_stats AS
SELECT
  agent_session_id,
  tool_name,
  COUNT(*) FILTER (WHERE status = 'ok')::bigint AS ok_calls,
  COUNT(*) FILTER (WHERE status = 'error')::bigint AS error_calls,
  AVG(duration_ms)::double precision AS avg_duration_ms
FROM tool_calls
GROUP BY agent_session_id, tool_name;

CREATE OR REPLACE VIEW v_agent_tcrc_entry_counts AS
SELECT
  agent_session_id,
  COUNT(*)::bigint AS tcrc_entry_count
FROM tool_result_cache_entries
GROUP BY agent_session_id;

CREATE OR REPLACE VIEW v_agent_referral_confidence AS
SELECT
  id,
  agent_session_id,
  turn_id,
  confidence,
  reference_text,
  created_at
FROM referral_cache_entries;
