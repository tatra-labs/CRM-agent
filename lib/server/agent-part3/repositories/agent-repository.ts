import type { PoolClient } from "pg";

import type { CompanyId } from "@/lib/types/api";
import type { SessionSummary, TurnSummary } from "@/lib/server/agent-part3/types";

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

function toIso(v: unknown): string {
  if (v instanceof Date) return v.toISOString();
  return String(v);
}

function toCompanyScope(v: unknown): CompanyId[] {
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

/** Resolve `agent_sessions` row by chat `session_id` (FK to `chat_sessions`). */
export async function getAgentSessionByChatSessionId(
  client: PoolClient,
  chatSessionId: string,
): Promise<AgentSessionRow | null> {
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
    SELECT
      id,
      session_id,
      system_type,
      user_id,
      session_company_scope,
      status,
      started_at,
      ended_at,
      metadata
    FROM agent_sessions
    WHERE session_id = $1::uuid
    LIMIT 1
    `,
    [chatSessionId],
  );
  const row = r.rows[0];
  if (!row) return null;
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

export async function getMaxTurnIndexForAgentSession(
  client: PoolClient,
  agentSessionId: string,
): Promise<number> {
  const r = await client.query<{ m: string | null }>(
    `
    SELECT MAX(turn_index)::text AS m
    FROM agent_turns
    WHERE agent_session_id = $1::uuid
    `,
    [agentSessionId],
  );
  const v = r.rows[0]?.m;
  if (v === null || v === undefined) return -1;
  const n = Number(v);
  return Number.isFinite(n) ? n : -1;
}

/** Latest completed user turn `user_message_ts` (for temporal "since last message"). */
export async function getLastUserMessageTsForAgentSession(
  client: PoolClient,
  agentSessionId: string,
): Promise<string | null> {
  const r = await client.query<{ ts: Date | null }>(
    `
    SELECT user_message_ts AS ts
    FROM agent_turns
    WHERE agent_session_id = $1::uuid
    ORDER BY turn_index DESC
    LIMIT 1
    `,
    [agentSessionId],
  );
  const ts = r.rows[0]?.ts;
  return ts ? toIso(ts) : null;
}

export async function updateAgentTurnCompletion(
  client: PoolClient,
  input: {
    turnId: string;
    assistantResponse: string;
    finalStatus: AgentTurnRow["final_status"];
    traceSummary?: Record<string, unknown>;
  },
): Promise<void> {
  await client.query(
    `
    UPDATE agent_turns
    SET
      assistant_response = $2,
      final_status = $3,
      trace_summary = COALESCE($4::jsonb, trace_summary)
    WHERE id = $1::uuid
    `,
    [
      input.turnId,
      input.assistantResponse,
      input.finalStatus,
      input.traceSummary ? JSON.stringify(input.traceSummary) : null,
    ],
  );
}

export type ChatHistoryTurnRow = {
  turn_index: number;
  user_message: string;
  assistant_response: string | null;
  user_message_ts: string;
};

export async function loadChatTurnsForHistory(
  client: PoolClient,
  agentSessionId: string,
): Promise<ChatHistoryTurnRow[]> {
  const r = await client.query<{
    turn_index: number;
    user_message: string;
    assistant_response: string | null;
    user_message_ts: Date;
  }>(
    `
    SELECT turn_index, user_message, assistant_response, user_message_ts
    FROM agent_turns
    WHERE agent_session_id = $1::uuid
    ORDER BY turn_index ASC
    `,
    [agentSessionId],
  );
  return r.rows.map((row) => ({
    turn_index: row.turn_index,
    user_message: row.user_message,
    assistant_response: row.assistant_response,
    user_message_ts: toIso(row.user_message_ts),
  }));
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

export async function appendMessage(
  client: PoolClient,
  input: {
    agentSessionId: string;
    turnId?: string;
    turnIndex?: number;
    role: string;
    agentName?: string;
    content: string;
    ts: Date;
    metadata?: Record<string, unknown>;
  },
): Promise<{ id: string }> {
  const r = await client.query<{ id: string }>(
    `
    INSERT INTO agent_messages (
      agent_session_id,
      turn_id,
      turn_index,
      role,
      agent_name,
      content,
      ts,
      metadata
    )
    VALUES (
      $1::uuid,
      $2::uuid,
      $3,
      $4,
      $5,
      $6,
      $7::timestamptz,
      $8::jsonb
    )
    RETURNING id
    `,
    [
      input.agentSessionId,
      input.turnId ?? null,
      input.turnIndex ?? null,
      input.role,
      input.agentName ?? null,
      input.content,
      input.ts.toISOString(),
      JSON.stringify(input.metadata ?? {}),
    ],
  );
  const row = r.rows[0];
  if (!row) throw new Error("appendMessage: expected row");
  return { id: row.id };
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

export async function insertTcrcEntry(
  client: PoolClient,
  input: {
    agentSessionId: string;
    turnId?: string;
    sourceToolCallId?: string;
    resultType: string;
    rawPayload: unknown;
    summaryPayload: unknown;
    shapeMetadata?: Record<string, unknown>;
  },
): Promise<{ resultId: string }> {
  const r = await client.query<{ id: string }>(
    `
    INSERT INTO tool_result_cache_entries (
      agent_session_id,
      turn_id,
      source_tool_call_id,
      result_type,
      raw_payload,
      summary_payload,
      shape_metadata
    )
    VALUES (
      $1::uuid,
      $2::uuid,
      $3::uuid,
      $4,
      $5::jsonb,
      $6::jsonb,
      $7::jsonb
    )
    RETURNING id
    `,
    [
      input.agentSessionId,
      input.turnId ?? null,
      input.sourceToolCallId ?? null,
      input.resultType,
      JSON.stringify(input.rawPayload ?? {}),
      JSON.stringify(input.summaryPayload ?? {}),
      JSON.stringify(input.shapeMetadata ?? {}),
    ],
  );
  const row = r.rows[0];
  if (!row) throw new Error("insertTcrcEntry: expected row");
  return { resultId: row.id };
}

export async function getTcrcEntryById(
  client: PoolClient,
  resultId: string,
): Promise<{
  id: string;
  agent_session_id: string;
  result_type: string;
  raw_payload: unknown;
  summary_payload: unknown;
  shape_metadata: unknown;
} | null> {
  const r = await client.query<{
    id: string;
    agent_session_id: string;
    result_type: string;
    raw_payload: unknown;
    summary_payload: unknown;
    shape_metadata: unknown;
  }>(
    `
    SELECT id, agent_session_id, result_type, raw_payload, summary_payload, shape_metadata
    FROM tool_result_cache_entries
    WHERE id = $1::uuid
    `,
    [resultId],
  );
  return r.rows[0] ?? null;
}

export async function listRecentTcrcEntries(
  client: PoolClient,
  agentSessionId: string,
  limit: number,
): Promise<
  {
    id: string;
    result_type: string;
    raw_payload: unknown;
    summary_payload: unknown;
    shape_metadata: unknown;
    created_at: string;
  }[]
> {
  const r = await client.query<{
    id: string;
    result_type: string;
    raw_payload: unknown;
    summary_payload: unknown;
    shape_metadata: unknown;
    created_at: Date;
  }>(
    `
    SELECT id, result_type, raw_payload, summary_payload, shape_metadata, created_at
    FROM tool_result_cache_entries
    WHERE agent_session_id = $1::uuid
    ORDER BY created_at DESC
    LIMIT $2
    `,
    [agentSessionId, Math.min(Math.max(1, limit), 100)],
  );
  return r.rows.map((row) => ({
    id: row.id,
    result_type: row.result_type,
    raw_payload: row.raw_payload,
    summary_payload: row.summary_payload,
    shape_metadata: row.shape_metadata,
    created_at: toIso(row.created_at),
  }));
}

export async function insertTcrcOp(
  client: PoolClient,
  input: {
    agentSessionId: string;
    turnId?: string;
    opType: string;
    inputResultIds: string[];
    outputResultId: string;
    opSpec: unknown;
  },
): Promise<{ id: string }> {
  const r = await client.query<{ id: string }>(
    `
    INSERT INTO tool_result_cache_ops (
      agent_session_id,
      turn_id,
      op_type,
      input_result_ids,
      output_result_id,
      op_spec
    )
    VALUES (
      $1::uuid,
      $2::uuid,
      $3,
      $4::uuid[],
      $5::uuid,
      $6::jsonb
    )
    RETURNING id
    `,
    [
      input.agentSessionId,
      input.turnId ?? null,
      input.opType,
      input.inputResultIds,
      input.outputResultId,
      JSON.stringify(input.opSpec ?? {}),
    ],
  );
  const row = r.rows[0];
  if (!row) throw new Error("insertTcrcOp: expected row");
  return { id: row.id };
}

export async function upsertReferral(
  client: PoolClient,
  input: {
    agentSessionId: string;
    turnId?: string;
    referenceText: string;
    resolvedType: string;
    resolvedId: string;
    confidence?: number;
    resolutionRationale?: string;
  },
): Promise<{ id: string }> {
  const r = await client.query<{ id: string }>(
    `
    INSERT INTO referral_cache_entries (
      agent_session_id,
      turn_id,
      reference_text,
      resolved_type,
      resolved_id,
      confidence,
      resolution_rationale
    )
    VALUES (
      $1::uuid,
      $2::uuid,
      $3,
      $4,
      $5::uuid,
      $6,
      $7
    )
    ON CONFLICT (agent_session_id, reference_text)
    DO UPDATE SET
      turn_id = EXCLUDED.turn_id,
      resolved_type = EXCLUDED.resolved_type,
      resolved_id = EXCLUDED.resolved_id,
      confidence = EXCLUDED.confidence,
      resolution_rationale = EXCLUDED.resolution_rationale,
      created_at = now()
    RETURNING id
    `,
    [
      input.agentSessionId,
      input.turnId ?? null,
      input.referenceText,
      input.resolvedType,
      input.resolvedId,
      input.confidence ?? null,
      input.resolutionRationale ?? null,
    ],
  );
  const row = r.rows[0];
  if (!row) throw new Error("upsertReferral: expected row");
  return { id: row.id };
}

export async function loadProceduralMemory(
  client: PoolClient,
  name: string,
): Promise<{ id: string; content: string; version: number } | null> {
  const r = await client.query<{
    id: string;
    content: string;
    version: number;
  }>(
    `
    SELECT id, content, version
    FROM procedural_memories
    WHERE name = $1 AND is_active = true
    ORDER BY version DESC
    LIMIT 1
    `,
    [name],
  );
  return r.rows[0] ?? null;
}

/**
 * Last N turns as {@link TurnSummary} — uses `user_message` / `assistant_response` as summary text.
 */
export async function loadRecentTurnSummaries(
  client: PoolClient,
  agentSessionId: string,
  limit: number,
): Promise<TurnSummary[]> {
  const r = await client.query<{
    id: string;
    user_message: string;
    assistant_response: string | null;
    user_message_ts: Date;
  }>(
    `
    SELECT id, user_message, assistant_response, user_message_ts
    FROM agent_turns
    WHERE agent_session_id = $1::uuid
    ORDER BY turn_index DESC
    LIMIT $2
    `,
    [agentSessionId, limit],
  );

  return r.rows.map((row) => {
    const assistant =
      row.assistant_response && row.assistant_response.trim().length > 0
        ? row.assistant_response
        : "(pending)";
    return {
      turn_id: row.id,
      user_summary: row.user_message,
      assistant_summary: assistant,
      ts: toIso(row.user_message_ts),
    };
  });
}

export async function loadSessionSummary(
  client: PoolClient,
  agentSessionId: string,
): Promise<SessionSummary | null> {
  const r = await client.query<{
    id: string;
    agent_session_id: string;
    summary_text: string;
    turn_index_start: number;
    turn_index_end: number;
    created_at: Date;
  }>(
    `
    SELECT id, agent_session_id, summary_text, turn_index_start, turn_index_end, created_at
    FROM session_summaries
    WHERE agent_session_id = $1::uuid
    ORDER BY created_at DESC
    LIMIT 1
    `,
    [agentSessionId],
  );
  const row = r.rows[0];
  if (!row) return null;

  const span = row.turn_index_end - row.turn_index_start + 1;
  return {
    summary_id: row.id,
    session_id: row.agent_session_id,
    summary_text: row.summary_text,
    turn_count_covered: span > 0 ? span : 1,
    created_at: toIso(row.created_at),
  };
}

export async function upsertSessionSummary(
  client: PoolClient,
  input: {
    agentSessionId: string;
    turnIndexStart: number;
    turnIndexEnd: number;
    summaryText: string;
    summaryJson: unknown;
  },
): Promise<{ id: string }> {
  const r = await client.query<{ id: string }>(
    `
    INSERT INTO session_summaries (
      agent_session_id,
      turn_index_start,
      turn_index_end,
      summary_text,
      summary_json
    )
    VALUES ($1::uuid, $2, $3, $4, $5::jsonb)
    RETURNING id
    `,
    [
      input.agentSessionId,
      input.turnIndexStart,
      input.turnIndexEnd,
      input.summaryText,
      JSON.stringify(input.summaryJson ?? {}),
    ],
  );
  const row = r.rows[0];
  if (!row) throw new Error("upsertSessionSummary: expected row");
  return { id: row.id };
}

export async function insertSemanticFact(
  client: PoolClient,
  input: {
    agentSessionId: string;
    factText: string;
    factType?: string;
    confidence?: number;
    sourceSummaryId?: string;
    embedding?: number[];
    metadata?: Record<string, unknown>;
  },
): Promise<{ id: string }> {
  const r = await client.query<{ id: string }>(
    `
    INSERT INTO semantic_memories (
      agent_session_id,
      fact_text,
      fact_type,
      confidence,
      source_summary_id,
      embedding,
      metadata
    )
    VALUES (
      $1::uuid,
      $2,
      $3,
      $4,
      $5::uuid,
      $6::double precision[],
      $7::jsonb
    )
    RETURNING id
    `,
    [
      input.agentSessionId,
      input.factText,
      input.factType ?? null,
      input.confidence ?? null,
      input.sourceSummaryId ?? null,
      input.embedding ?? null,
      JSON.stringify(input.metadata ?? {}),
    ],
  );
  const row = r.rows[0];
  if (!row) throw new Error("insertSemanticFact: expected row");
  return { id: row.id };
}

export async function insertSemanticFacts(
  client: PoolClient,
  facts: Array<{
    agentSessionId: string;
    factText: string;
    factType?: string;
    confidence?: number;
    sourceSummaryId?: string;
    embedding?: number[];
    metadata?: Record<string, unknown>;
  }>,
): Promise<{ ids: string[] }> {
  const ids: string[] = [];
  for (const f of facts) {
    const { id } = await insertSemanticFact(client, f);
    ids.push(id);
  }
  return { ids };
}

/** Latest checkpoint `turn_index_end` for session-summary scheduling (Phase 7). */
export async function getLatestSessionSummaryTurnEnd(
  client: PoolClient,
  agentSessionId: string,
): Promise<number | null> {
  const r = await client.query<{ turn_index_end: number }>(
    `
    SELECT turn_index_end
    FROM session_summaries
    WHERE agent_session_id = $1::uuid
    ORDER BY created_at DESC
    LIMIT 1
    `,
    [agentSessionId],
  );
  const row = r.rows[0];
  return row ? row.turn_index_end : null;
}

export async function loadAgentTurnsInRange(
  client: PoolClient,
  agentSessionId: string,
  turnIndexStart: number,
  turnIndexEnd: number,
): Promise<AgentTurnRow[]> {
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
    SELECT
      id,
      agent_session_id,
      turn_index,
      user_message,
      user_message_ts,
      assistant_response,
      final_status,
      trace_summary,
      created_at
    FROM agent_turns
    WHERE agent_session_id = $1::uuid
      AND turn_index >= $2
      AND turn_index <= $3
    ORDER BY turn_index ASC
    `,
    [agentSessionId, turnIndexStart, turnIndexEnd],
  );

  return r.rows.map((row) => ({
    id: row.id,
    agent_session_id: row.agent_session_id,
    turn_index: row.turn_index,
    user_message: row.user_message,
    user_message_ts: toIso(row.user_message_ts),
    assistant_response: row.assistant_response,
    final_status: row.final_status,
    trace_summary: row.trace_summary,
    created_at: toIso(row.created_at),
  }));
}

/**
 * Lexical overlap against user query (+ optional session summary hint). No pgvector required (Phase 7).
 * Returns facts with at least one token match; if none, returns [].
 */
export async function searchSemanticMemoriesLexical(
  client: PoolClient,
  input: {
    agentSessionId: string;
    queryText: string;
    sessionSummaryHint?: string;
    limit: number;
  },
): Promise<
  Array<{
    semantic_memory_id: string;
    fact: string;
    confidence: number;
    source_summary_id?: string;
  }>
> {
  const r = await client.query<{
    id: string;
    fact_text: string;
    confidence: string | null;
    source_summary_id: string | null;
  }>(
    `
    SELECT id, fact_text, confidence::text AS confidence, source_summary_id
    FROM semantic_memories
    WHERE agent_session_id = $1::uuid
    ORDER BY created_at DESC
    LIMIT 200
    `,
    [input.agentSessionId],
  );

  const blob = `${input.queryText}\n${input.sessionSummaryHint ?? ""}`.toLowerCase();
  const words = [
    ...new Set(
      blob
        .split(/\W+/u)
        .map((w) => w.trim())
        .filter((w) => w.length > 2),
    ),
  ].slice(0, 32);

  const scored = r.rows.map((row) => {
    const ft = row.fact_text.toLowerCase();
    let score = 0;
    for (const w of words) {
      if (ft.includes(w)) score += 1;
    }
    const c = row.confidence ? Number(row.confidence) : 0.5;
    return {
      row,
      score,
      confidence: Number.isFinite(c) ? Math.min(1, Math.max(0, c)) : 0.5,
    };
  });

  scored.sort((a, b) => b.score - a.score || b.confidence - a.confidence);
  const picked = scored.filter((s) => s.score > 0).slice(0, input.limit);

  return picked.map((s) => ({
    semantic_memory_id: s.row.id,
    fact: s.row.fact_text,
    confidence: s.confidence,
    ...(s.row.source_summary_id
      ? { source_summary_id: s.row.source_summary_id }
      : {}),
  }));
}
