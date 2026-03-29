import { apiFetch } from "@/lib/api/client";
import { apiRoutes } from "@/lib/api/routes";
import {
  debugTraceDetailSchema,
  debugTraceListResponseSchema,
} from "@/lib/types/api";

/**
 * Full trace tree payload for Observation (`doc/backend-design.md` §4.6).
 */
export async function fetchDebugTraceDetail(traceId: string) {
  return apiFetch(apiRoutes.debugTrace(traceId), {
    schema: debugTraceDetailSchema,
  });
}

/**
 * Optional list endpoint (`doc/backend-design.md` §4.6). Fails if the route
 * is not implemented — callers should catch.
 */
export async function fetchDebugTracesList() {
  return apiFetch(apiRoutes.debugTraces, {
    schema: debugTraceListResponseSchema,
  });
}
