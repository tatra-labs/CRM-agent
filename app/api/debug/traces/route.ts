import { NextResponse } from "next/server";
import { z } from "zod";

import { resolveAuth } from "@/lib/server/auth";
import { getPool } from "@/lib/server/db";
import { jsonError } from "@/lib/server/errors";

import type { DebugTraceListResponse } from "@/lib/types/api";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const auth = await resolveAuth(request);
  if (!auth.ok) {
    return jsonError(auth.status, "UNAUTHORIZED", auth.message);
  }

  const pool = getPool();
  if (!pool) {
    const body: DebugTraceListResponse = { data: [] };
    return NextResponse.json(body);
  }

  const url = new URL(request.url);
  const qAgent = z.enum(["1", "2"]).optional().safeParse(url.searchParams.get("agent") ?? undefined);
  const qSessionId = z.string().uuid().optional().safeParse(url.searchParams.get("session_id") ?? undefined);
  const qLimit = z.coerce.number().int().min(1).max(200).optional().safeParse(url.searchParams.get("limit") ?? undefined);
  if (!qAgent.success || !qSessionId.success || !qLimit.success) {
    return jsonError(400, "VALIDATION", "Invalid query params");
  }
  const limit = qLimit.data ?? 120;

  const client = await pool.connect();
  try {
    const conditions: string[] = [];
    const params: unknown[] = [];
    if (qAgent.data === "1") {
      conditions.push(`s.system_type = 'stateless_v1'`);
    } else if (qAgent.data === "2") {
      conditions.push(`s.system_type = 'stateful_v2'`);
    }
    if (qSessionId.data) {
      params.push(qSessionId.data);
      conditions.push(`s.session_id = $${params.length}::uuid`);
    }
    params.push(limit);
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const r = await client.query<{
      trace_id: string;
      route: string;
      started_at: Date;
      session_id: string | null;
      agent_session_id: string;
      system_type: string;
      turn_id: string;
      turn_index: number;
      user_message: string;
      final_status: string;
    }>(
      `
      SELECT
        COALESCE(t.trace_summary->>'trace_id', t.id::text) AS trace_id,
        CASE WHEN s.system_type = 'stateful_v2' THEN '/api/chat' ELSE '/api/ask' END AS route,
        t.created_at AS started_at,
        s.session_id::text AS session_id,
        s.id::text AS agent_session_id,
        s.system_type,
        t.id::text AS turn_id,
        t.turn_index,
        t.user_message,
        t.final_status
      FROM agent_turns t
      JOIN agent_sessions s ON s.id = t.agent_session_id
      ${where}
      ORDER BY t.created_at DESC
      LIMIT $${params.length}
      `,
      params,
    );

    const body: DebugTraceListResponse = {
      data: r.rows.map((row) => ({
        trace_id: row.trace_id,
        route: row.route,
        started_at: row.started_at.toISOString(),
        session_id: row.session_id ?? undefined,
        agent_session_id: row.agent_session_id,
        system_type: row.system_type,
        turn_id: row.turn_id,
        turn_index: row.turn_index,
        user_message: row.user_message,
        final_status: row.final_status,
      })),
    };
    return NextResponse.json(body);
  } finally {
    client.release();
  }
}
