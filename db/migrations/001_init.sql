-- Tatra backend Phase 0 — core relational schema (`doc/design.md` §10, simplified for ingest FK later).
-- Apply with: npm run db:migrate

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE tenants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE api_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key_hash TEXT NOT NULL UNIQUE,
  tenant_id UUID NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  label TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_api_keys_tenant ON api_keys (tenant_id);

CREATE TABLE companies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, slug)
);

CREATE INDEX idx_companies_tenant ON companies (tenant_id);

CREATE TABLE accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies (id) ON DELETE CASCADE,
  ingest_job_id UUID,
  source_row_number INT,
  account_name TEXT NOT NULL,
  display_account_name TEXT,
  match_key TEXT,
  owner TEXT,
  rank TEXT,
  engagement_temperature TEXT,
  last_activity DATE,
  state TEXT,
  segment TEXT,
  category TEXT,
  territory TEXT,
  extensions JSONB NOT NULL DEFAULT '{}'::jsonb,
  field_metadata_snapshot JSONB,
  row_flags JSONB,
  duplicate_group_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_accounts_company ON accounts (company_id);
CREATE INDEX idx_accounts_company_match ON accounts (company_id, match_key);
CREATE INDEX idx_accounts_state ON accounts (company_id, state);

-- Seed demo tenant + companies (stable ids — set DEFAULT_TENANT_ID in .env to match).
INSERT INTO tenants (id, slug, name)
VALUES (
    '00000000-0000-4000-8000-000000000001',
    'demo',
    'Demo Tenant'
  );

INSERT INTO companies (id, tenant_id, slug, name)
VALUES
  (
    '10000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000001',
    'company-a',
    'Company A'
  ),
  (
    '10000000-0000-4000-8000-000000000002',
    '00000000-0000-4000-8000-000000000001',
    'company-b',
    'Company B'
  );
