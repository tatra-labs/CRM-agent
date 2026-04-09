/**
 * Static procedural block for the Part 2 supervisor (MVP).
 * Prefer loading from `procedural_memories` in DB when Phase 7 seeds exist.
 */
export const SUPERVISOR_PROCEDURAL_MEMORY_PART2_V1 = `
Procedural playbook (Part 2 — stateless):
- Children: question_clarifying, sql_querying, cypher_querying. Optional: referral, tcrc_management.
- Tools: execute_sql_read_only, execute_cypher_read_only, internet_search, tcrc_add/get/list_ops.
- AgentState (Part 2): requestId, sessionId?, turnId, nowTs, sessionCompanyScope, userQuery,
  clarifiedIntent?, plan?, toolCallResultCache { result_ids }.
- Flow: supervisor → clarifier → plan → SQL and/or Cypher → TCRC summaries → sufficiency → stop.
- Company scope is frozen for the request; database tools must not widen scope.
`.trim();
