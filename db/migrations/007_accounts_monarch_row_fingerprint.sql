-- Per-row Tatra multiset fingerprint for ingest dedupe (worker skips duplicate rows).
ALTER TABLE accounts
  ADD COLUMN IF NOT EXISTS tatra_row_fingerprint TEXT;

CREATE INDEX IF NOT EXISTS idx_accounts_company_tatra_row_fingerprint
  ON accounts (company_id, tatra_row_fingerprint)
  WHERE tatra_row_fingerprint IS NOT NULL;
