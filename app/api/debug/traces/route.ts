import { NextResponse } from "next/server";

import { resolveAuth } from "@/lib/server/auth";
import { jsonError } from "@/lib/server/errors";

import type { DebugTraceListResponse } from "@/lib/types/api";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const auth = await resolveAuth(request);
  if (!auth.ok) {
    return jsonError(auth.status, "UNAUTHORIZED", auth.message);
  }

  const body: DebugTraceListResponse = {
    data: [],
    meta: {
      not_implemented: true,
      hint: "Trace index is empty until Langfuse / agent wiring (Phase 8 placeholder).",
    },
  };

  return NextResponse.json(body);
}
