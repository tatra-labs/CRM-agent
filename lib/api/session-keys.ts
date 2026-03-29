/**
 * Browser sessionStorage keys — align with `plan/frontend_plan.md` Phase 0.4.
 * Only access these from client-side code or inside `typeof window !== "undefined"` guards.
 */
export const SESSION_STORAGE_KEYS = {
  apiKey: "tatra_api_key",
  /** `a` | `b` | `all` — drives `?company=` on `GET /api/accounts` only (Phase 1+). */
  companyFilter: "tatra_company_filter",
  agent1History: "agent1_history",
  agent2Sessions: "agent2_sessions",
  lastTracePayload: "last_trace_payload",
} as const;
