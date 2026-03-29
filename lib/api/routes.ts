/**
 * API path prefixes — match `doc/backend-design.md`.
 * Use with `apiFetch` (paths are relative to API base).
 */
export const apiRoutes = {
  health: "/api/health",
  companies: "/api/companies",
  accounts: "/api/accounts",
  ingest: "/api/ingest",
  ingestStatus: (jobId: string) => `/api/ingest/${encodeURIComponent(jobId)}/status`,
  ingestReview: (jobId: string) => `/api/ingest/${encodeURIComponent(jobId)}/review`,
  ask: "/api/ask",
  chat: "/api/chat",
  chatHistory: (sessionId: string) =>
    `/api/chat/${encodeURIComponent(sessionId)}/history`,
  debugTrace: (traceId: string) =>
    `/api/debug/traces/${encodeURIComponent(traceId)}`,
  debugTraces: "/api/debug/traces",
  graphStats: "/api/graph/stats",
  graphQuery: "/api/graph/query",
} as const;
