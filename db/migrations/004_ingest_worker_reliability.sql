-- Phase 5: worker reliability + scale metadata
-- - retry scheduling columns
-- - stage enum expansion for richer progress
-- - queue scan index for retry-ready jobs
--
-- One column per ALTER for broad PostgreSQL compatibility with IF NOT EXISTS.

ALTER TABLE ingest_jobs
  ADD COLUMN IF NOT EXISTS attempt_count INT NOT NULL DEFAULT 0;

ALTER TABLE ingest_jobs
  ADD COLUMN IF NOT EXISTS next_retry_at TIMESTAMPTZ;

ALTER TABLE ingest_jobs
  ADD COLUMN IF NOT EXISTS last_error_code TEXT;

ALTER TABLE ingest_jobs
  DROP CONSTRAINT IF EXISTS ingest_jobs_stage_check;

ALTER TABLE ingest_jobs
  ADD CONSTRAINT ingest_jobs_stage_check
  CHECK (
    stage IS NULL OR stage IN (
      'analyze',
      'map',
      'load',
      'load_relational',
      'project_graph'
    )
  );

CREATE INDEX IF NOT EXISTS idx_ingest_jobs_retry_ready
  ON ingest_jobs (status, next_retry_at, created_at);

