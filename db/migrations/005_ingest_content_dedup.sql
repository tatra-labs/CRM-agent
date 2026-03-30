-- Idempotent ingest dedupe: same CSV bytes + company → skip re-upload (`content_sha256`).
ALTER TABLE ingest_jobs
  ADD COLUMN IF NOT EXISTS content_sha256 TEXT;

CREATE INDEX IF NOT EXISTS idx_ingest_jobs_company_content_sha256
  ON ingest_jobs (company_id, content_sha256)
  WHERE content_sha256 IS NOT NULL;
