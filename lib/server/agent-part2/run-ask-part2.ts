import { randomUUID } from "node:crypto";

import {
  createAgentSession,
  insertTurn,
  recordToolCall,
  withTransaction,
} from "@/lib/server/agent-persistence-core";
import { getPool } from "@/lib/server/db";
import { isAnthropicApiKeyConfigured } from "@/lib/env";
import type { AskResponse } from "@/lib/types/api";
import type { CompanyId } from "@/lib/types/api";

import { AnthropicClientPart2 } from "@/lib/server/agent-part2/llm/anthropic-client";
import { runClarifierAgentPart2 } from "@/lib/server/agent-part2/agents/clarifier";
import { runCypherAgentPart2 } from "@/lib/server/agent-part2/agents/cypher";
import { runSqlAgentPart2 } from "@/lib/server/agent-part2/agents/sql";
import { createPart2ToolAdapters, type Part2ToolCallLogEntry } from "@/lib/server/agent-part2/tool-adapters";
import { TcrcServicePart2 } from "@/lib/server/agent-part2/tcrc-service";
import type { AgentStatePart2, CypherAgentResult, SqlAgentResult } from "@/lib/server/agent-part2/types";
import { emptyCompanyScopeErrorPart2 } from "@/lib/server/agent-part2/tools";

const SQL_TIMEOUT_MS = 30_000;
const ROW_LIMIT = 100;
const MAX_CLARIFIER_WEB = 6;

function buildEvidenceSummary(input: {
  sql?: SqlAgentResult;
  cypher?: CypherAgentResult;
}): string {
  const parts: string[] = [];
  if (input.sql?.summary) {
    const id = input.sql.tcrc_result_id ? ` [${input.sql.tcrc_result_id}]` : "";
    parts.push(`SQL${id}: ${input.sql.summary.intent}; rows=${input.sql.row_count}.`);
  }
  if (input.cypher?.summary) {
    const id = input.cypher.tcrc_result_id ? ` [${input.cypher.tcrc_result_id}]` : "";
    parts.push(`Cypher${id}: ${input.cypher.summary.intent}; rows=${input.cypher.row_count}.`);
  }
  if (parts.length === 0) {
    return "No database tools ran for this question (intent-only or web-only path).";
  }
  return parts.join("\n");
}

async function synthesizeAnswerPart2(input: {
  client: AnthropicClientPart2;
  question: string;
  clarifiedSummary: string;
  evidenceSummary: string;
  correlationId: string;
}): Promise<string> {
  const { client, question, clarifiedSummary, evidenceSummary, correlationId } = input;
  const res = await client.createMessage({
    promptVersion: "part2_synthesis_v1",
    correlationId,
    system: `You are a careful analyst for Tatra CRM data.
Answer the user's question using ONLY the Clarified intent and Evidence summary below.
Do not invent tables, columns, or row values. If evidence is insufficient, say what is missing.
Reference TCRC ids in square brackets when citing cached tool summaries.`,
    messages: [
      {
        role: "user",
        content: `User question:\n${question}\n\nClarified intent:\n${clarifiedSummary}\n\nEvidence (summaries only):\n${evidenceSummary}`,
      },
    ],
    maxTokens: 2000,
    temperature: 0.2,
  });
  return res.text.trim();
}

export type RunAskPart2Input = {
  question: string;
  sessionCompanyScope: CompanyId[];
};

/**
 * Part 2 one-shot ask: clarifier → optional parallel SQL/Cypher → synthesis from summaries only.
 */
export async function runAskPart2(input: RunAskPart2Input): Promise<AskResponse> {
  const started = Date.now();
  const requestId = randomUUID();
  const sessionId = randomUUID();
  const turnId = randomUUID();
  const traceId = randomUUID();

  if (!isAnthropicApiKeyConfigured()) {
    return {
      answer: {
        type: "error",
        message: "ANTHROPIC_API_KEY is not configured.",
      },
      evidence_summary: "LLM not available.",
      trace: {
        trace_id: traceId,
        latency_ms: Date.now() - started,
        session_company_scope: input.sessionCompanyScope,
        reasoning_summary: "Missing ANTHROPIC_API_KEY",
        tool_called: [],
        langfuse_url: null,
        confidence: null,
      },
      ui_payload: null,
      meta: { not_implemented: true, reason: "no_anthropic" },
    };
  }

  if (input.sessionCompanyScope.length === 0) {
    const msg = emptyCompanyScopeErrorPart2().message;
    return {
      answer: { type: "error", message: msg },
      evidence_summary: msg,
      trace: {
        trace_id: traceId,
        latency_ms: Date.now() - started,
        session_company_scope: [],
        reasoning_summary: "Empty company scope",
        tool_called: [],
        langfuse_url: null,
        confidence: null,
      },
      ui_payload: null,
      meta: { not_implemented: false, error: "empty_scope" },
    };
  }

  const toolLog: Part2ToolCallLogEntry[] = [];
  const tcrc = new TcrcServicePart2();
  const pool = getPool();

  let auditAgentSessionId: string | null = null;
  let auditTurnId: string | null = null;
  if (pool) {
    const conn = await pool.connect();
    try {
      await withTransaction(conn, async (tx) => {
        const sess = await createAgentSession(tx, {
          systemType: "stateless_v1",
          sessionCompanyScope: input.sessionCompanyScope,
          metadata: {
            trace_id: traceId,
            request_id: requestId,
            source: "part2_ask",
          },
        });
        const turn = await insertTurn(tx, {
          agentSessionId: sess.id,
          turnIndex: 0,
          userMessage: input.question,
          userMessageTs: new Date(),
        });
        auditAgentSessionId = sess.id;
        auditTurnId = turn.id;
      });
    } finally {
      conn.release();
    }
  }

  const effectiveTurnId = auditTurnId ?? turnId;

  const tools = createPart2ToolAdapters({
    pool,
    tcrc,
    onToolCall: (e) => toolLog.push(e),
    sessionCompanyScopeForAudit: input.sessionCompanyScope,
    onToolAudit:
      pool && auditAgentSessionId && auditTurnId
        ? async (p) => {
            const c = await pool.connect();
            try {
              await recordToolCall(c, {
                agentSessionId: auditAgentSessionId!,
                turnId: auditTurnId!,
                toolName: p.toolName,
                toolInput: p.toolInput,
                toolOutputRaw: p.toolOutputRaw,
                toolOutputSummary: p.toolOutputSummary,
                status: p.status,
                durationMs: p.durationMs,
                error: p.error,
                sessionCompanyScope: p.sessionCompanyScope,
                ts: new Date(),
              });
            } finally {
              c.release();
            }
          }
        : undefined,
  });
  const client = new AnthropicClientPart2();

  const state: AgentStatePart2 = {
    systemType: "stateless_v1",
    requestId,
    sessionId,
    turnId: effectiveTurnId,
    nowTs: new Date().toISOString(),
    sessionCompanyScope: input.sessionCompanyScope,
    userQuery: {
      text: input.question,
      ts: new Date().toISOString(),
    },
    toolCallResultCache: { result_ids: [] },
  };

  const clarified = await runClarifierAgentPart2({
    state,
    client,
    tools,
    maxWebSearches: MAX_CLARIFIER_WEB,
    correlationId: requestId,
  });
  state.clarifiedIntent = clarified;

  if (clarified.ambiguity_detected && clarified.clarification_question?.trim()) {
    return {
      answer: {
        type: "clarify",
        clarification_question: clarified.clarification_question,
        objective: clarified.objective,
      },
      evidence_summary: "Clarifier requested clarification before database work.",
      trace: {
        trace_id: traceId,
        latency_ms: Date.now() - started,
        session_company_scope: input.sessionCompanyScope,
        reasoning_summary: "Ambiguity detected — ask user",
        tool_called: toolLog.map((t) => t.tool),
        langfuse_url: null,
        confidence: null,
      },
      ui_payload: null,
      meta: { not_implemented: false, clarify: true },
    };
  }

  const sources = clarified.required_sources;
  let sqlResult: SqlAgentResult | undefined;
  let cypherResult: CypherAgentResult | undefined;

  const sqlNeeded = sources.includes("sql");
  const cypherNeeded = sources.includes("cypher");

  if (sqlNeeded && cypherNeeded) {
    [sqlResult, cypherResult] = await Promise.all([
      runSqlAgentPart2({
        state,
        client,
        tools,
        timeoutMs: SQL_TIMEOUT_MS,
        rowLimit: ROW_LIMIT,
        correlationId: requestId,
      }),
      runCypherAgentPart2({
        state,
        client,
        tools,
        timeoutMs: SQL_TIMEOUT_MS,
        rowLimit: ROW_LIMIT,
        correlationId: requestId,
      }),
    ]);
  } else {
    if (sqlNeeded) {
      sqlResult = await runSqlAgentPart2({
        state,
        client,
        tools,
        timeoutMs: SQL_TIMEOUT_MS,
        rowLimit: ROW_LIMIT,
        correlationId: requestId,
      });
    }
    if (cypherNeeded) {
      cypherResult = await runCypherAgentPart2({
        state,
        client,
        tools,
        timeoutMs: SQL_TIMEOUT_MS,
        rowLimit: ROW_LIMIT,
        correlationId: requestId,
      });
    }
  }

  if (sqlResult?.tcrc_result_id) {
    state.toolCallResultCache.result_ids.push(sqlResult.tcrc_result_id);
  }
  if (cypherResult?.tcrc_result_id) {
    state.toolCallResultCache.result_ids.push(cypherResult.tcrc_result_id);
  }

  const evidenceSummary = buildEvidenceSummary({ sql: sqlResult, cypher: cypherResult });
  const clarifiedSummary = JSON.stringify(clarified, null, 2);

  const answerText = await synthesizeAnswerPart2({
    client,
    question: input.question,
    clarifiedSummary,
    evidenceSummary,
    correlationId: requestId,
  });

  return {
    answer: {
      type: "part2_answer",
      text: answerText,
      clarified_intent: clarified,
      tcrc_result_ids: [...state.toolCallResultCache.result_ids],
    },
    evidence_summary: evidenceSummary,
    trace: {
      trace_id: traceId,
      latency_ms: Date.now() - started,
      session_company_scope: input.sessionCompanyScope,
      reasoning_summary: "Part 2 clarifier → SQL/Cypher (optional) → synthesis from summaries",
      tool_called: toolLog.map((t) => t.tool),
      langfuse_url: null,
      confidence: null,
    },
    ui_payload: null,
    meta: { not_implemented: false, part2: true },
  };
}
