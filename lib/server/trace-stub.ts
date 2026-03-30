import { randomUUID } from "node:crypto";

import type { TraceEnvelope } from "@/lib/types/api";

/** Minimal trace envelope so Observation / UI stay stable (`plan/backend_plan.md` §8.3). */
export function buildPlaceholderTrace(
  latencyMs: number,
  sessionCompanyScope?: string[],
): TraceEnvelope {
  const trace_id = randomUUID();
  return {
    trace_id,
    latency_ms: Math.round(latencyMs),
    session_company_scope: sessionCompanyScope as TraceEnvelope["session_company_scope"],
    reasoning_summary:
      "Placeholder — agent layer not wired in this backend-only phase (Phase 8).",
    tool_called: [],
    context_retrieved: [],
    memory_nodes_traversed: 0,
    confidence: null,
    langfuse_url: null,
  };
}
