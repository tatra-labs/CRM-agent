-- Required for `upsertReferral` ON CONFLICT (agent_session_id, reference_text).
CREATE UNIQUE INDEX IF NOT EXISTS idx_referral_cache_session_phrase
  ON referral_cache_entries (agent_session_id, reference_text);
