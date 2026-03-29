import { NextResponse } from "next/server";
import { z } from "zod";

import { resolveAuth } from "@/lib/server/auth";
import { jsonError } from "@/lib/server/errors";

import type { DebugTraceDetail } from "@/lib/types/api";

export const runtime = "nodejs";

const traceIdParam = z.string().min(1);

type RouteContext = { params: Promise<{ trace_id: string }> };

export async function GET(
  _request: Request,
  context: RouteContext,
): Promise<NextResponse<DebugTraceDetail | { error: unknown }>> {
  const auth = await resolveAuth(_request);
  if (!auth.ok) {
    return jsonError(auth.status, "UNAUTHORIZED", auth.message);
  }

  const { trace_id: raw } = await context.params;
  const idParse = traceIdParam.safeParse(raw);
  if (!idParse.success) {
    return jsonError(400, "VALIDATION", "Invalid trace_id");
  }
  const traceId = idParse.data;

  const body: DebugTraceDetail = {
    trace_id: traceId,
    route: "/api/placeholder",
    session_company_scope: [],
    started_at: new Date(0).toISOString(),
    total_latency_ms: 0,
    langgraph: { nodes: [] },
    model_calls: [],
    tool_calls: [],
    statistics: {},
    final_response: {},
    meta: {
      not_implemented: true,
      hint: "Full trace payloads require Langfuse / agent integration (Phase 8 placeholder).",
    },
  };

  return NextResponse.json(body);
}
