-- Semantic ingest dedupe: same company + same multiset of Tatra-mapped rows (`canonical_fingerprint`).
ALTER TABLE ingest_jobs
  ADD COLUMN IF NOT EXISTS canonical_fingerprint TEXT;

CREATE INDEX IF NOT EXISTS idx_ingest_jobs_company_canonical_fp
  ON ingest_jobs (company_id, canonical_fingerprint)
  WHERE canonical_fingerprint IS NOT NULL;
