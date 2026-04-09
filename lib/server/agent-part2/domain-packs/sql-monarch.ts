/** Hand-maintained Tatra SQL domain pack — swap this file to change SQL agent grounding without touching orchestrator code. */
export function getSqlDomainPackTatraV1(): string {
  return `
[SQL Domain Pack: Tatra v1]

Entities:
- companies(id, slug, name, created_at)
- accounts(id, company_id, account_name, owner, rank, last_activity, state, segment, category, territory, extensions, ingest_job_id, created_at, updated_at)
- ingest_jobs(id, filename, status, created_at, completed_at)

Joins: accounts.company_id = companies.id; accounts.ingest_job_id = ingest_jobs.id
Tatra schema rules:
- accounts.state stores US state postal codes (two-letter), not full names.
- When user says a full state name (e.g. "California"), map to code in SQL predicate (e.g. state = 'CA').
- Prefer case-insensitive safety for user-facing filters when useful (e.g. upper(state) = 'CA').
Safety: read-only SQL; LIMIT rows; executor enforces session_company_scope on company_id.
`.trim();
}
