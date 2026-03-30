import { NextResponse } from "next/server";
import { z } from "zod";

import { resolveAuth } from "@/lib/server/auth";
import { jsonError } from "@/lib/server/errors";

import type { ChatHistoryResponse } from "@/lib/types/api";

export const runtime = "nodejs";

const uuidParam = z.string().uuid();

type RouteContext = { params: Promise<{ session_id: string }> };

export async function GET(
  _request: Request,
  context: RouteContext,
): Promise<NextResponse<ChatHistoryResponse | { error: unknown }>> {
  const auth = await resolveAuth(_request);
  if (!auth.ok) {
    return jsonError(auth.status, "UNAUTHORIZED", auth.message);
  }

  const { session_id: rawId } = await context.params;
  const idParse = uuidParam.safeParse(rawId);
  if (!idParse.success) {
    return jsonError(400, "VALIDATION", "Invalid session_id");
  }
  const sessionId = idParse.data;

  const body: ChatHistoryResponse = {
    session_id: sessionId,
    messages: [],
    meta: {
      turn_count: 0,
    },
  };

  return NextResponse.json(body);
}
