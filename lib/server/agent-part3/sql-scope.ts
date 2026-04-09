/**
 * Same contract as `agent-part2/sql-scope.ts` — duplicated for Part 3 (no cross-imports).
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
