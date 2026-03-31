import { NextResponse } from "next/server";
import { z } from "zod";

import { resolveAuth } from "@/lib/server/auth";
import { getPool } from "@/lib/server/db";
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
  const pool = getPool();
  if (!pool) {
    return jsonError(404, "NOT_FOUND", "Trace not found");
  }

  const client = await pool.connect();
  try {
    const turn = await client.query<{
      turn_id: string;
      agent_session_id: string;
      session_id: string | null;
      system_type: string;
      user_message: string;
      user_message_ts: Date;
      assistant_response: string | null;
      final_status: string;
      trace_summary: unknown;
      turn_created_at: Date;
      session_company_scope: string[];
      session_started_at: Date;
    }>(
      `
      SELECT
        t.id::text AS turn_id,
        s.id::text AS agent_session_id,
        s.session_id::text AS session_id,
        s.system_type,
        t.user_message,
        t.user_message_ts,
        t.assistant_response,
        t.final_status,
        t.trace_summary,
        t.created_at AS turn_created_at,
        s.session_company_scope::text[] AS session_company_scope,
        s.started_at AS session_started_at
      FROM agent_turns t
      JOIN agent_sessions s ON s.id = t.agent_session_id
      WHERE (t.trace_summary->>'trace_id' = $1 OR t.id::text = $1)
      ORDER BY t.created_at DESC
      LIMIT 1
      `,
      [traceId],
    );
    const t = turn.rows[0];
    if (!t) {
      return jsonError(404, "NOT_FOUND", "Trace not found");
    }

    const toolCalls = await client.query<{
      id: string;
      tool_name: string;
      tool_input: unknown;
      tool_output_raw: unknown;
      tool_output_summary: unknown;
      status: string;
      duration_ms: number | null;
      error: unknown;
      ts: Date;
      session_company_scope: string[];
    }>(
      `
      SELECT
        id::text AS id,
        tool_name,
        tool_input,
        tool_output_raw,
        tool_output_summary,
        status,
        duration_ms,
        error,
        ts,
        session_company_scope::text[] AS session_company_scope
      FROM tool_calls
      WHERE agent_session_id = $1::uuid
        AND (turn_id = $2::uuid OR turn_id IS NULL)
      ORDER BY ts ASC
      `,
      [t.agent_session_id, t.turn_id],
    );

    const stepEvents = await client.query<{
      step_index: number;
      event_kind: string;
      agent_name: string | null;
      prompt_version: string | null;
      detail: unknown;
      latency_ms: number | null;
      input_tokens: number | null;
      output_tokens: number | null;
      correlation_id: string | null;
      created_at: Date;
    }>(
      `
      SELECT
        step_index,
        event_kind,
        agent_name,
        prompt_version,
        detail,
        latency_ms,
        input_tokens,
        output_tokens,
        correlation_id,
        created_at
      FROM agent_step_events
      WHERE agent_session_id = $1::uuid
        AND (turn_id = $2::uuid OR turn_id IS NULL)
      ORDER BY step_index ASC, created_at ASC
      `,
      [t.agent_session_id, t.turn_id],
    );

    const deadLetters = await client.query<{
      id: string;
      tool_name: string;
      failure_stage: string;
      payload_digest: unknown;
      error_message: string | null;
      error_detail: unknown;
      created_at: Date;
    }>(
      `
      SELECT
        id::text AS id,
        tool_name,
        failure_stage,
        payload_digest,
        error_message,
        error_detail,
        created_at
      FROM agent_tool_dead_letter
      WHERE agent_session_id = $1::uuid
        AND (turn_id = $2::uuid OR turn_id IS NULL)
      ORDER BY created_at ASC
      `,
      [t.agent_session_id, t.turn_id],
    );

    const tcrc = await client.query<{
      id: string;
      result_type: string;
      raw_payload: unknown;
      summary_payload: unknown;
      shape_metadata: unknown;
      created_at: Date;
    }>(
      `
      SELECT
        id::text AS id,
        result_type,
        raw_payload,
        summary_payload,
        shape_metadata,
        created_at
      FROM tool_result_cache_entries
      WHERE agent_session_id = $1::uuid
        AND (turn_id = $2::uuid OR turn_id IS NULL)
      ORDER BY created_at ASC
      `,
      [t.agent_session_id, t.turn_id],
    );

    const referrals = await client.query<{
      id: string;
      reference_text: string;
      resolved_type: string;
      resolved_id: string;
      confidence: string | null;
      resolution_rationale: string | null;
      created_at: Date;
    }>(
      `
      SELECT
        id::text AS id,
        reference_text,
        resolved_type,
        resolved_id::text AS resolved_id,
        confidence::text AS confidence,
        resolution_rationale,
        created_at
      FROM referral_cache_entries
      WHERE agent_session_id = $1::uuid
      ORDER BY created_at DESC
      LIMIT 30
      `,
      [t.agent_session_id],
    );

    const memory = await client.query<{
      kind: string;
      id: string;
      created_at: Date;
      payload: unknown;
    }>(
      `
      SELECT
        'session_summary' AS kind,
        id::text AS id,
        created_at,
        jsonb_build_object(
          'summary_text', summary_text,
          'turn_start', turn_index_start,
          'turn_end', turn_index_end
        ) AS payload
      FROM session_summaries
      WHERE agent_session_id = $1::uuid
      UNION ALL
      SELECT
        'semantic_memory' AS kind,
        id::text AS id,
        created_at,
        jsonb_build_object(
          'fact_text', fact_text,
          'confidence', confidence,
          'source_summary_id', source_summary_id
        ) AS payload
      FROM semantic_memories
      WHERE agent_session_id = $1::uuid
      ORDER BY created_at DESC
      LIMIT 120
      `,
      [t.agent_session_id],
    );

    const traceSummary =
      t.trace_summary && typeof t.trace_summary === "object"
        ? (t.trace_summary as Record<string, unknown>)
        : {};

    const body: DebugTraceDetail = {
      trace_id: traceId,
      route: t.system_type === "stateful_v2" ? "/api/chat" : "/api/ask",
      session_id: t.session_id ?? undefined,
      session_company_scope: t.session_company_scope ?? [],
      started_at: t.turn_created_at.toISOString(),
      total_latency_ms: Number(traceSummary.latency_ms ?? 0),
      langgraph: {
        nodes: stepEvents.rows.map((e) => ({
          step_index: e.step_index,
          event_kind: e.event_kind,
          agent_name: e.agent_name,
          prompt_version: e.prompt_version,
          detail: e.detail,
          latency_ms: e.latency_ms,
          input_tokens: e.input_tokens,
          output_tokens: e.output_tokens,
          correlation_id: e.correlation_id,
          created_at: e.created_at.toISOString(),
        })),
      },
      model_calls: stepEvents.rows
        .filter((e) => e.event_kind.includes("llm"))
        .map((e) => ({
          step_index: e.step_index,
          prompt_version: e.prompt_version,
          detail: e.detail,
          latency_ms: e.latency_ms,
          input_tokens: e.input_tokens,
          output_tokens: e.output_tokens,
          created_at: e.created_at.toISOString(),
        })),
      tool_calls: toolCalls.rows.map((r) => ({
        id: r.id,
        tool_name: r.tool_name,
        status: r.status,
        duration_ms: r.duration_ms,
        tool_input: r.tool_input,
        tool_output_summary: r.tool_output_summary,
        tool_output_raw: r.tool_output_raw,
        error: r.error,
        ts: r.ts.toISOString(),
        session_company_scope: r.session_company_scope,
      })),
      statistics: {
        system_type: t.system_type,
        agent_session_id: t.agent_session_id,
        turn_id: t.turn_id,
        turn_status: t.final_status,
        tool_call_count: toolCalls.rowCount,
        step_event_count: stepEvents.rowCount,
        dead_letter_count: deadLetters.rowCount,
        tcrc_entry_count: tcrc.rowCount,
      },
      final_response: {
        user_message: t.user_message,
        user_message_ts: t.user_message_ts.toISOString(),
        assistant_response: t.assistant_response,
        final_status: t.final_status,
        trace_summary: traceSummary,
      },
      trajectory: {
        step_events: stepEvents.rows,
        tool_calls: toolCalls.rows,
        dead_letters: deadLetters.rows,
        tcrc_entries: tcrc.rows,
        referrals: referrals.rows,
        memory_layer: memory.rows,
      },
    };
    return NextResponse.json(body);
  } finally {
    client.release();
  }
}
