/**
 * Browser sessionStorage keys — align with `plan/frontend_plan.md` Phase 0.4.
 * Only access these from client-side code or inside `typeof window !== "undefined"` guards.
 */
export const SESSION_STORAGE_KEYS = {
  /** JSON `CompanyId[]` — which companies are accessible to agents before session lock. */
  accessibleCompanies: "tatra_accessible_companies",
  /**
   * Legacy single-select; migrated on read by `DemoSettingsProvider` if needed.
   * @deprecated
   */
  companyFilter: "tatra_company_filter",
  /** JSON `{ sessionId, companies: CompanyId[] }` — Agent 2 chat session lock (`doc/backend-design.md` §2.4). */
  chatSessionLock: "tatra_chat_session_lock",
  /** `"true"` \| `"false"` — accessible companies right sidebar expanded. */
  sidebarCompaniesOpen: "tatra_sidebar_companies_open",
  agent1History: "agent1_history",
  /** localStorage — must match `lib/demo/agent1-sessions.ts` (`tatra_agent1_sessions`). */
  agent1Sessions: "tatra_agent1_sessions",
  /** localStorage — must match `lib/demo/agent2-sessions.ts` (`tatra_agent2_sessions`). */
  agent2Sessions: "tatra_agent2_sessions",
  lastTracePayload: "last_trace_payload",
  /** JSON `string[]` — recent ingest `job_id`s when `GET /api/ingest` is unavailable (`plan/frontend_plan.md` §5.1). */
  ingestJobIdsFallback: "tatra_ingest_job_ids_fallback",
} as const;
