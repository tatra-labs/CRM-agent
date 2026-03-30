/**
 * Wrap read-only SQL so the executor enforces `session_company_scope` even if the model omits filters.
 * Prefer queries that project `company_id` (accounts, ingest_jobs) or `id` for `companies`-only selects.
 */
export function buildScopedSqlQuery(rawSql: string): { text: string } {
  const trimmed = rawSql.trim().replace(/;\s*$/, "");
  const fromCompaniesOnly =
    /\bfrom\s+companies\b/i.test(trimmed) &&
    !/\bfrom\s+accounts\b/i.test(trimmed) &&
    !/\bfrom\s+ingest_jobs\b/i.test(trimmed);

  if (fromCompaniesOnly) {
    return {
      text: `
SELECT * FROM (
${trimmed}
) AS _agent_scope
WHERE _agent_scope.id = ANY($1::uuid[])
`.trim(),
    };
  }

  return {
    text: `
SELECT * FROM (
${trimmed}
) AS _agent_scope
WHERE _agent_scope.company_id = ANY($1::uuid[])
`.trim(),
  };
}
