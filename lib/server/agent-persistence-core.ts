/**
 * Shared Postgres helpers for `agent_sessions`, `agent_turns`, and `tool_calls`.
 * Used by Part 3 repositories and by Part 2 `run-ask` audit (no agent-tree cross-imports).
 */
import type { PoolClient } from "pg";

import type { CompanyId } from "@/lib/types/api";

export type AgentSessionRow = {
  id: string;
  session_id: string | null;
  system_type: "stateless_v1" | "stateful_v2";
  user_id: string | null;
  session_company_scope: CompanyId[];
  status: "active" | "closed";
  started_at: string;
  ended_at: string | null;
  metadata: Record<string, unknown>;
};

export type AgentTurnRow = {
  id: string;
  agent_session_id: string;
  turn_index: number;
  user_message: string;
  user_message_ts: string;
  assistant_response: string | null;
  final_status: "running" | "succeeded" | "needs_clarification" | "failed";
  trace_summary: unknown;
  created_at: string;
};

export function toIso(v: unknown): string {
  if (v instanceof Date) return v.toISOString();
  return String(v);
}

export function toCompanyScope(v: unknown): CompanyId[] {
  if (!Array.isArray(v)) return [];
  return v.filter((x): x is CompanyId => typeof x === "string");
}

export async function withTransaction<T>(
  client: PoolClient,
  fn: (tx: PoolClient) => Promise<T>,
): Promise<T> {
  await client.query("BEGIN");
  try {
    const out = await fn(client);
    await client.query("COMMIT");
    return out;
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  }
}

export async function createAgentSession(
  client: PoolClient,
  input: {
    sessionId?: string;
    systemType: "stateless_v1" | "stateful_v2";
    userId?: string;
    sessionCompanyScope: CompanyId[];
    metadata?: Record<string, unknown>;
  },
): Promise<AgentSessionRow> {
  const r = await client.query<{
    id: string;
    session_id: string | null;
    system_type: "stateless_v1" | "stateful_v2";
    user_id: string | null;
    session_company_scope: unknown;
    status: "active" | "closed";
    started_at: Date;
    ended_at: Date | null;
    metadata: unknown;
  }>(
    `
    INSERT INTO agent_sessions (
      session_id,
      system_type,
      user_id,
      session_company_scope,
      metadata
    )
    VALUES (
      $1::uuid,
      $2,
      $3,
      $4::uuid[],
      $5::jsonb
    )
    RETURNING
      id,
      session_id,
      system_type,
      user_id,
      session_company_scope,
      status,
      started_at,
      ended_at,
      metadata
    `,
    [
      input.sessionId ?? null,
      input.systemType,
      input.userId ?? null,
      input.sessionCompanyScope,
      JSON.stringify(input.metadata ?? {}),
    ],
  );

  const row = r.rows[0];
  if (!row) throw new Error("createAgentSession: expected row");

  return {
    id: row.id,
    session_id: row.session_id,
    system_type: row.system_type,
    user_id: row.user_id,
    session_company_scope: toCompanyScope(row.session_company_scope),
    status: row.status,
    started_at: toIso(row.started_at),
    ended_at: row.ended_at ? toIso(row.ended_at) : null,
    metadata:
      row.metadata && typeof row.metadata === "object"
        ? (row.metadata as Record<string, unknown>)
        : {},
  };
}

export async function insertTurn(
  client: PoolClient,
  input: {
    agentSessionId: string;
    turnIndex: number;
    userMessage: string;
    userMessageTs: Date;
  },
): Promise<AgentTurnRow> {
  const r = await client.query<{
    id: string;
    agent_session_id: string;
    turn_index: number;
    user_message: string;
    user_message_ts: Date;
    assistant_response: string | null;
    final_status: AgentTurnRow["final_status"];
    trace_summary: unknown;
    created_at: Date;
  }>(
    `
    INSERT INTO agent_turns (
      agent_session_id,
      turn_index,
      user_message,
      user_message_ts
    )
    VALUES ($1::uuid, $2, $3, $4::timestamptz)
    RETURNING
      id,
      agent_session_id,
      turn_index,
      user_message,
      user_message_ts,
      assistant_response,
      final_status,
      trace_summary,
      created_at
    `,
    [
      input.agentSessionId,
      input.turnIndex,
      input.userMessage,
      input.userMessageTs.toISOString(),
    ],
  );
  const row = r.rows[0];
  if (!row) throw new Error("insertTurn: expected row");
  return {
    id: row.id,
    agent_session_id: row.agent_session_id,
    turn_index: row.turn_index,
    user_message: row.user_message,
    user_message_ts: toIso(row.user_message_ts),
    assistant_response: row.assistant_response,
    final_status: row.final_status,
    trace_summary: row.trace_summary,
    created_at: toIso(row.created_at),
  };
}

export async function recordToolCall(
  client: PoolClient,
  input: {
    agentSessionId: string;
    turnId?: string;
    toolName: string;
    toolInput: unknown;
    toolOutputRaw?: unknown;
    toolOutputSummary?: unknown;
    status: "ok" | "error";
    durationMs?: number;
    error?: unknown;
    sessionCompanyScope: CompanyId[];
    ts: Date;
  },
): Promise<{ id: string }> {
  const r = await client.query<{ id: string }>(
    `
    INSERT INTO tool_calls (
      agent_session_id,
      turn_id,
      tool_name,
      tool_input,
      tool_output_raw,
      tool_output_summary,
      status,
      duration_ms,
      error,
      session_company_scope,
      ts
    )
    VALUES (
      $1::uuid,
      $2::uuid,
      $3,
      $4::jsonb,
      $5::jsonb,
      $6::jsonb,
      $7,
      $8,
      $9::jsonb,
      $10::uuid[],
      $11::timestamptz
    )
    RETURNING id
    `,
    [
      input.agentSessionId,
      input.turnId ?? null,
      input.toolName,
      JSON.stringify(input.toolInput ?? {}),
      input.toolOutputRaw == null ? null : JSON.stringify(input.toolOutputRaw),
      input.toolOutputSummary == null
        ? null
        : JSON.stringify(input.toolOutputSummary),
      input.status,
      input.durationMs ?? null,
      input.error == null ? null : JSON.stringify(input.error),
      input.sessionCompanyScope,
      input.ts.toISOString(),
    ],
  );
  const row = r.rows[0];
  if (!row) throw new Error("recordToolCall: expected row");
  return { id: row.id };
}

export async function updateAgentTurnCompletion(
  client: PoolClient,
  input: {
    turnId: string;
    assistantResponse: string;
    finalStatus: "succeeded" | "needs_clarification" | "failed";
    traceSummary: unknown;
  },
): Promise<void> {
  await client.query(
    `
    UPDATE agent_turns
    SET
      assistant_response = $2,
      final_status = $3,
      trace_summary = $4::jsonb
    WHERE id = $1::uuid
    `,
    [
      input.turnId,
      input.assistantResponse,
      input.finalStatus,
      JSON.stringify(input.traceSummary ?? {}),
    ],
  );
}
