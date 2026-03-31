import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";

import type { ChatResponse } from "@/lib/types/api";
import type { CompanyId } from "@/lib/types/api";
import type { TraceEnvelope } from "@/lib/types/api";

import { createPart3ChildRunners } from "@/lib/server/agent-part3/child-runners";
import { createPart3ToolAdapters, type Part3ToolCallLogEntry } from "@/lib/server/agent-part3/part3-tool-adapters";
import { applyMemoryPackToAgentState, loadMemoryPackForAgentTurn } from "@/lib/server/agent-part3/memory/loader";
import { runSessionSummaryPipelineIfNeeded } from "@/lib/server/agent-part3/memory/session-summary";
import { AnthropicClientPart3 } from "@/lib/server/agent-part3/llm/anthropic-client";
import {
  insertAgentToolDeadLetter,
  persistAgentTurnObservability,
  type SupervisorLlmSpanPart3,
} from "@/lib/server/agent-part3/repositories/agent-phase10-repository";
import {
  createAgentSession,
  getAgentSessionByChatSessionId,
  getLastUserMessageTsForAgentSession,
  getMaxTurnIndexForAgentSession,
  insertTurn,
  recordToolCall,
  updateAgentTurnCompletion,
  withTransaction,
} from "@/lib/server/agent-part3/repositories/agent-repository";
import { runSupervisorDecisionLlmPart3 } from "@/lib/server/agent-part3/supervisor-llm";
import { runSupervisorTurnPart3, type SupervisorStepEventPart3 } from "@/lib/server/agent-part3/supervisor";
import { TcrcServicePart3 } from "@/lib/server/agent-part3/tcrc-service";
import type { AgentStatePart3 } from "@/lib/server/agent-part3/types";
import { scopeArraysEqual } from "@/lib/server/session-scope";

function mapFinalStatus(state: AgentStatePart3): "succeeded" | "needs_clarification" | "failed" {
  if (state.activeStep === "blocked_empty_scope") return "failed";
  if (state.stopReason === "ask_user") return "needs_clarification";
  if (
    state.stopReason === "tools_adapter_missing" ||
    state.stopReason === "web_search_budget_exhausted" ||
    state.stopReason === "missing_next_child"
  ) {
    return "failed";
  }
  return "succeeded";
}

async function synthesizeAssistantMessagePart3(input: {
  client: AnthropicClientPart3;
  state: AgentStatePart3;
  correlationId: string;
}): Promise<string> {
  const { state, client, correlationId } = input;

  if (state.stopReason === "ask_user") {
    const missing = state.plan?.missing_information;
    if (Array.isArray(missing) && missing.length) {
      return missing.filter((x) => typeof x === "string").join("\n");
    }
    return "Could you share a bit more detail so I can continue?";
  }

  if (state.activeStep === "blocked_empty_scope") {
    return (
      state.stopReason ??
      "No accessible companies in session scope. Select at least one company before querying."
    );
  }

  const outline = state.plan?.final_response_outline;
  if (Array.isArray(outline) && outline.length > 0) {
    const bullets = outline.filter((x) => typeof x === "string").join("\n");
    const evidence = JSON.stringify(state.plan ?? {}, null, 2).slice(0, 12_000);
    const res = await client.createMessage({
      promptVersion: "part3_chat_synthesis_v1",
      correlationId,
      system: `You are a careful analyst for Tatra CRM data. Answer the user in clear prose using the outline and plan evidence. Do not invent tables or columns. Reference TCRC ids in square brackets when citing cached summaries.`,
      messages: [
        {
          role: "user",
          content: `User question:\n${state.userQuery.text}\n\nOutline:\n${bullets}\n\nPlan evidence (JSON):\n${evidence}`,
        },
      ],
      maxTokens: 2500,
      temperature: 0.2,
    });
    return res.text.trim();
  }

  const rationale = state.plan?.supervisor_rationale;
  if (typeof rationale === "string" && rationale.trim()) {
    return rationale.trim();
  }

  if (state.stopReason === "max_steps") {
    return "I reached the step limit for this turn. Try narrowing your question or ask a follow-up.";
  }

  return "I could not complete a full answer for this turn. Try rephrasing or adjusting company scope.";
}

function buildTrace(input: {
  traceId: string;
  latencyMs: number;
  sessionCompanyScope: CompanyId[];
  reasoningSummary: string;
  toolNames: string[];
  stepEvents: SupervisorStepEventPart3[];
}): TraceEnvelope {
  return {
    trace_id: input.traceId,
    latency_ms: Math.round(input.latencyMs),
    session_company_scope: input.sessionCompanyScope,
    reasoning_summary: input.reasoningSummary,
    tool_called: input.toolNames,
    langfuse_url: null,
    confidence: null,
    context_retrieved: input.stepEvents.map((e) => `${e.kind}:${e.step}`),
  };
}

export type RunChatPart3Input = {
  pool: Pool | null;
  /** Transaction client (caller holds connection). */
  db: PoolClient;
  chatSessionId: string;
  message: string;
  sessionCompanyScope: CompanyId[];
  userMessageTs: Date;
};

/**
 * Stateful multi-turn chat: memory load → supervisor loop → persist turn → optional session summary.
 */
export async function runChatPart3(input: RunChatPart3Input): Promise<ChatResponse> {
  const started = Date.now();
  const traceId = randomUUID();
  const requestId = randomUUID();
  const pool = input.pool;

  const body = await withTransaction(input.db, async (tx) => {
    let agentSession = await getAgentSessionByChatSessionId(tx, input.chatSessionId);
    if (!agentSession) {
      agentSession = await createAgentSession(tx, {
        sessionId: input.chatSessionId,
        systemType: "stateful_v2",
        sessionCompanyScope: input.sessionCompanyScope,
      });
    } else if (!scopeArraysEqual(agentSession.session_company_scope, input.sessionCompanyScope)) {
      const e = new Error("AGENT_SCOPE_MISMATCH");
      e.name = "AgentScopeMismatch";
      throw e;
    }

    const previousUserMessageTs = await getLastUserMessageTsForAgentSession(tx, agentSession.id);
    const maxIdx = await getMaxTurnIndexForAgentSession(tx, agentSession.id);
    const nextTurnIndex = maxIdx + 1;

    const turnRow = await insertTurn(tx, {
      agentSessionId: agentSession.id,
      turnIndex: nextTurnIndex,
      userMessage: input.message,
      userMessageTs: input.userMessageTs,
    });

    const memoryPack = await loadMemoryPackForAgentTurn(tx, {
      agentSessionId: agentSession.id,
      userQueryText: input.message,
    });

    const baseState: AgentStatePart3 = {
      systemType: "stateful_v2",
      requestId,
      sessionId: input.chatSessionId,
      turnId: turnRow.id,
      nowTs: new Date().toISOString(),
      previousUserMessageTs: previousUserMessageTs ?? undefined,
      sessionCompanyScope: input.sessionCompanyScope,
      userQuery: {
        text: input.message,
        ts: input.userMessageTs.toISOString(),
      },
      toolCallResultCache: { result_ids: [] },
    };

    let state = applyMemoryPackToAgentState(baseState, memoryPack);

    const toolLog: Part3ToolCallLogEntry[] = [];
    const stepEvents: SupervisorStepEventPart3[] = [];
    const supervisorLlmSpans: SupervisorLlmSpanPart3[] = [];
    const tcrc = new TcrcServicePart3(tx, agentSession.id);
    const tools = createPart3ToolAdapters({
      pool,
      tcrc,
      chatSessionId: input.chatSessionId,
      turnId: turnRow.id,
      sessionCompanyScopeForAudit: input.sessionCompanyScope,
      onToolCall: (e) => toolLog.push(e),
      onToolAudit: async (p) => {
        await recordToolCall(tx, {
          agentSessionId: agentSession.id,
          turnId: turnRow.id,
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
      },
      onToolFailure: async (p) => {
        await insertAgentToolDeadLetter(tx, {
          agentSessionId: agentSession.id,
          turnId: turnRow.id,
          toolName: p.toolName,
          failureStage: p.failureStage,
          payloadDigest: p.payloadDigest,
          errorMessage: p.errorMessage,
          sessionCompanyScope: input.sessionCompanyScope,
        });
      },
    });

    const client = new AnthropicClientPart3();
    const children = createPart3ChildRunners({
      client,
      tools,
      tcrc,
      correlationId: requestId,
      referralContext: {
        tx,
        agentSessionId: agentSession.id,
        turnId: turnRow.id,
      },
    });

    state = await runSupervisorTurnPart3(state, {
      decide: (ctx) =>
        runSupervisorDecisionLlmPart3({
          state: ctx.state,
          client,
          correlationId: requestId,
          ctx,
          proceduralMemoryText: memoryPack.proceduralMemoryText,
          tcrc,
          onAfterLlm: async (span) => {
            supervisorLlmSpans.push(span);
          },
        }),
      children,
      tools,
    }, {
      maxSteps: 8,
      maxWebSearches: 8,
      onStep: (ev) => {
        stepEvents.push(ev);
      },
    });

    await persistAgentTurnObservability(tx, {
      agentSessionId: agentSession.id,
      turnId: turnRow.id,
      sessionCompanyScope: input.sessionCompanyScope,
      correlationId: requestId,
      stepEvents,
      supervisorLlmSpans,
    });

    const assistantText = await synthesizeAssistantMessagePart3({
      client,
      state,
      correlationId: requestId,
    });

    const finalStatus = mapFinalStatus(state);
    const reasoningSummary =
      typeof state.plan?.supervisor_rationale === "string"
        ? state.plan.supervisor_rationale
        : `stop=${state.stopReason ?? "unknown"}`;

    const trace = buildTrace({
      traceId,
      latencyMs: Date.now() - started,
      sessionCompanyScope: input.sessionCompanyScope,
      reasoningSummary,
      toolNames: toolLog.map((t) => t.tool),
      stepEvents,
    });

    await updateAgentTurnCompletion(tx, {
      turnId: turnRow.id,
      assistantResponse: assistantText,
      finalStatus,
      traceSummary: {
        trace_id: traceId,
        stop_reason: state.stopReason,
        tool_log: toolLog,
        supervisor_steps: stepEvents,
      },
    });

    await runSessionSummaryPipelineIfNeeded(tx, {
      agentSessionId: agentSession.id,
      currentTurnIndex: nextTurnIndex,
      anthropic: client,
      correlationId: requestId,
    });

    const referentId = state.referralCache?.referent_id;

    const response: ChatResponse = {
      session_id: input.chatSessionId,
      assistant_message: assistantText,
      trace,
      ui_payload: null,
      ...(referentId ? { referent_id: referentId } : {}),
      meta: { part3: true, turn_index: nextTurnIndex },
    };

    return response;
  });

  return body;
}
