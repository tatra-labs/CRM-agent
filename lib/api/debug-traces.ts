import { apiFetch } from "@/lib/api/client";
import { apiRoutes } from "@/lib/api/routes";
import { debugTraceListResponseSchema } from "@/lib/types/api";

/**
 * Optional list endpoint (`doc/backend-design.md` §4.6). Fails if the route
 * is not implemented — callers should catch.
 */
export async function fetchDebugTracesList() {
  return apiFetch(apiRoutes.debugTraces, {
    schema: debugTraceListResponseSchema,
  });
}
