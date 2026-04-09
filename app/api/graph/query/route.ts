import { resolveAuth } from "@/lib/server/auth";
import { jsonError } from "@/lib/server/errors";

export const runtime = "nodejs";

/**
 * Restricted template queries only (`doc/backend-design.md` §4.7).
 * Allowlisted execution is deferred to the agent/query layer.
 */
export async function POST(request: Request) {
  const auth = await resolveAuth(request);
  if (!auth.ok) {
    return jsonError(auth.status, "UNAUTHORIZED", auth.message);
  }

  return jsonError(
    501,
    "NOT_IMPLEMENTED",
    "Graph template queries are not implemented yet; use GET /api/graph/stats for label counts.",
  );
}
