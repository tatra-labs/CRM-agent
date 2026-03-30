-- Allow `stateful_v2` on `agent_sessions` (Part 3). Safe if 008 already included both values.
ALTER TABLE agent_sessions
  DROP CONSTRAINT IF EXISTS agent_sessions_system_type_check;

ALTER TABLE agent_sessions
  ADD CONSTRAINT agent_sessions_system_type_check
  CHECK (system_type IN ('stateless_v1', 'stateful_v2'));
