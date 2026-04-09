import { NextResponse } from "next/server";
import { z } from "zod";

import { resolveAuth } from "@/lib/server/auth";
import { jsonError } from "@/lib/server/errors";
import { getPool } from "@/lib/server/db";
import {
  getAgentSessionByChatSessionId,
  loadChatTurnsForHistory,
} from "@/lib/server/agent-part3/repositories/agent-repository";

import type { ChatHistoryResponse, ChatMessage } from "@/lib/types/api";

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

  const pool = getPool();
  if (!pool) {
    return jsonError(503, "SERVICE_UNAVAILABLE", "Database not configured");
  }

  const client = await pool.connect();
  try {
    const agentSession = await getAgentSessionByChatSessionId(client, sessionId);
    if (!agentSession) {
      const body: ChatHistoryResponse = {
        session_id: sessionId,
        messages: [],
        meta: { turn_count: 0 },
      };
      return NextResponse.json(body);
    }

    const turns = await loadChatTurnsForHistory(client, agentSession.id);
    const messages: ChatMessage[] = [];
    for (const t of turns) {
      messages.push({
        role: "user",
        content: t.user_message,
        created_at: t.user_message_ts,
      });
      if (t.assistant_response && t.assistant_response.trim().length > 0) {
        messages.push({
          role: "assistant",
          content: t.assistant_response,
        });
      }
    }

    const body: ChatHistoryResponse = {
      session_id: sessionId,
      messages,
      meta: {
        turn_count: turns.length,
      },
    };

    return NextResponse.json(body);
  } finally {
    client.release();
  }
}
