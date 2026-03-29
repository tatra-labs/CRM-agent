-- Core ingest metadata + chat session scope (`doc/design.md` §10, `plan/backend_plan.md` §5.2).
-- RLS: deferred — API/repos enforce `company_id`; enable in Supabase later if needed (§5.3).

-- ---------------------------------------------------------------------------
-- 10.3 ingest_field_mappings — one row per source column decision per job
-- ---------------------------------------------------------------------------
CREATE TABLE ingest_field_mappings (
  id BIGSERIAL PRIMARY KEY,
  job_id UUID NOT NULL REFERENCES ingest_jobs (id) ON DELETE CASCADE,
  source_column TEXT NOT NULL,
  target_kind TEXT NOT NULL CHECK (target_kind IN ('tatra', 'extension', 'ignored')),
  tatra_field TEXT,
  extension_key TEXT,
  score_llm NUMERIC(4, 3),
  score_fuzzy NUMERIC(4, 3),
  score_combined NUMERIC(4, 3),
  score_details JSONB,
  llm_rationale TEXT,
  requires_review BOOLEAN NOT NULL DEFAULT false,
  approved_by TEXT,
  approved_at TIMESTAMPTZ
);

CREATE INDEX idx_ingest_field_mappings_job ON ingest_field_mappings (job_id);

-- ---------------------------------------------------------------------------
-- 10.4 ingest_field_metadata — per job, per Tatra field interpretive metadata
-- ---------------------------------------------------------------------------
CREATE TABLE ingest_field_metadata (
  id BIGSERIAL PRIMARY KEY,
  job_id UUID NOT NULL REFERENCES ingest_jobs (id) ON DELETE CASCADE,
  tatra_field TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  observed_values_sample JSONB,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (job_id, tatra_field)
);

CREATE INDEX idx_ingest_field_metadata_job ON ingest_field_metadata (job_id);

-- ---------------------------------------------------------------------------
-- 10.5 ingest_review_tasks — optional HITL queue (one active row per job)
-- ---------------------------------------------------------------------------
CREATE TABLE ingest_review_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id UUID NOT NULL UNIQUE REFERENCES ingest_jobs (id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'open',
  blocking_reasons JSONB NOT NULL DEFAULT '[]'::jsonb,
  proposed_patch JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ
);

-- ---------------------------------------------------------------------------
-- Chat session scope freeze (`doc/backend-design.md` §2.5) — placeholder storage
-- ---------------------------------------------------------------------------
CREATE TABLE chat_sessions (
  session_id UUID PRIMARY KEY,
  session_company_scope JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_chat_sessions_updated ON chat_sessions (updated_at DESC);

-- ---------------------------------------------------------------------------
-- 10.6 accounts — extra indexes (GIN on extensions, duplicate groups)
-- ---------------------------------------------------------------------------
CREATE INDEX idx_accounts_duplicate_group ON accounts (duplicate_group_id)
  WHERE duplicate_group_id IS NOT NULL;

CREATE INDEX idx_accounts_extensions_gin ON accounts USING GIN (extensions);
