/**
 * Static procedural block for the Part 3 supervisor (MVP).
 * DB-backed procedural_memories may override at runtime in later phases.
 */
export const SUPERVISOR_PROCEDURAL_MEMORY_PART3_V1 = `
Procedural playbook (Part 3 — stateful):
- Children: question_clarifying, sql_querying, cypher_querying, referral, tcrc_management.
- Tools: execute_sql_read_only, execute_cypher_read_only, internet_search, tcrc_add/get/list_ops.
- AgentState: includes toolCallResultCache, referralCache?, proceduralMemoryId?, recentTurns?,
  sessionSummary?, semanticMemoryHits?.
- Flow: optional referral → clarifier → plan → SQL/Cypher → TCRC → sufficiency; TCRC Management for derived views.
- Session company scope is frozen; database and graph tools must enforce it.
`.trim();
