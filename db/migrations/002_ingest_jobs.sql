-- Ingest job queue + FK from accounts (`doc/design.md` §10, `plan/backend_plan.md` §5–7).
-- Apply after 001_init.sql

CREATE TABLE ingest_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies (id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (
    status IN (
      'queued',
      'processing',
      'awaiting_review',
      'complete',
      'failed'
    )
  ),
  stage TEXT CHECK (stage IN ('analyze', 'map', 'load')),
  filename TEXT,
  storage_path TEXT,
  rows_total INT,
  rows_processed INT,
  errors JSONB NOT NULL DEFAULT '[]'::jsonb,
  warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
  table_metadata JSONB,
  field_status JSONB,
  mapping JSONB,
  human_review_required BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_ingest_jobs_company ON ingest_jobs (company_id);
CREATE INDEX idx_ingest_jobs_status ON ingest_jobs (status);
CREATE INDEX idx_ingest_jobs_created ON ingest_jobs (created_at DESC);

ALTER TABLE accounts
  ADD CONSTRAINT fk_accounts_ingest_job
  FOREIGN KEY (ingest_job_id) REFERENCES ingest_jobs (id) ON DELETE SET NULL;
