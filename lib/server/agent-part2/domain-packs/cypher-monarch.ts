/** Hand-maintained graph domain pack for Cypher agent prompts. */
export function getCypherDomainPackTatraV1(): string {
  return `
[Cypher Domain Pack: Tatra v1]

Conventions: company-scoped nodes/relationships; bind company_id from server scope, not raw user text.
Style: explicit labels, bounded result sets, read-only patterns.
Safety: executor enforces company scope on graph reads.
`.trim();
}
