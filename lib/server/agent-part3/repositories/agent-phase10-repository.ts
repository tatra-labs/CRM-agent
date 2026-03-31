import type { PoolClient } from "pg";

import type { CompanyId } from "@/lib/types/api";
import type { SupervisorStepEventPart3 } from "@/lib/server/agent-part3/supervisor";

export type InsertAgentStepEventInput = {
  agentSessionId: string;
  turnId: string | null;
  stepIndex: number;
  eventKind: string;
  agentName?: string | null;
  promptVersion?: string | null;
  detail: Record<string, unknown>;
  latencyMs?: number | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
  correlationId?: string | null;
  sessionCompanyScope: CompanyId[];
};

export async function insertAgentStepEvent(
  client: PoolClient,
  input: InsertAgentStepEventInput,
): Promise<{ id: string }> {
  const r = await client.query<{ id: string }>(
    `
    INSERT INTO agent_step_events (
      agent_session_id,
      turn_id,
      step_index,
      event_kind,
      agent_name,
      prompt_version,
      detail,
      latency_ms,
      input_tokens,
      output_tokens,
      correlation_id,
      session_company_scope
    )
    VALUES (
      $1::uuid,
      $2::uuid,
      $3,
      $4,
      $5,
      $6,
      $7::jsonb,
      $8,
      $9,
      $10,
      $11,
      $12::uuid[]
    )
    RETURNING id
    `,
    [
      input.agentSessionId,
      input.turnId,
      input.stepIndex,
      input.eventKind,
      input.agentName ?? null,
      input.promptVersion ?? null,
      JSON.stringify(input.detail),
      input.latencyMs ?? null,
      input.inputTokens ?? null,
      input.outputTokens ?? null,
      input.correlationId ?? null,
      input.sessionCompanyScope,
    ],
  );
  const row = r.rows[0];
  if (!row) throw new Error("insertAgentStepEvent: expected row");
  return { id: row.id };
}

export async function insertAgentToolDeadLetter(
  client: PoolClient,
  input: {
    agentSessionId: string;
    turnId: string | null;
    toolName: string;
    failureStage: string;
    payloadDigest: Record<string, unknown>;
    errorMessage: string;
    errorDetail?: Record<string, unknown>;
    sessionCompanyScope: CompanyId[];
  },
): Promise<{ id: string }> {
  const r = await client.query<{ id: string }>(
    `
    INSERT INTO agent_tool_dead_letter (
      agent_session_id,
      turn_id,
      tool_name,
      failure_stage,
      payload_digest,
      error_message,
      error_detail,
      session_company_scope
    )
    VALUES (
      $1::uuid,
      $2::uuid,
      $3,
      $4,
      $5::jsonb,
      $6,
      $7::jsonb,
      $8::uuid[]
    )
    RETURNING id
    `,
    [
      input.agentSessionId,
      input.turnId,
      input.toolName,
      input.failureStage,
      JSON.stringify(input.payloadDigest),
      input.errorMessage,
      input.errorDetail ? JSON.stringify(input.errorDetail) : null,
      input.sessionCompanyScope,
    ],
  );
  const row = r.rows[0];
  if (!row) throw new Error("insertAgentToolDeadLetter: expected row");
  return { id: row.id };
}

export type SupervisorLlmSpanPart3 = {
  stepIndex: number;
  promptVersion: string;
  latencyMs: number;
  inputTokens?: number;
  outputTokens?: number;
  promptContext?: {
    systemPrompt: string;
    userPrompt: string;
    loopContext: string;
  };
};

/**
 * Persist supervisor loop events in order: before each `supervisor_decision`, insert matching
 * `supervisor_llm` row (token/latency) when available. Detail is structured metadata only.
 */
export async function persistAgentTurnObservability(
  client: PoolClient,
  input: {
    agentSessionId: string;
    turnId: string;
    sessionCompanyScope: CompanyId[];
    correlationId: string;
    stepEvents: SupervisorStepEventPart3[];
    supervisorLlmSpans: SupervisorLlmSpanPart3[];
  },
): Promise<void> {
  const llmByStep = new Map(
    input.supervisorLlmSpans.map((s) => [s.stepIndex, s] as const),
  );

  for (const ev of input.stepEvents) {
    if (ev.kind === "supervisor_decision") {
      const llm = llmByStep.get(ev.step);
      if (llm) {
        await insertAgentStepEvent(client, {
          agentSessionId: input.agentSessionId,
          turnId: input.turnId,
          stepIndex: ev.step,
          eventKind: "supervisor_llm",
          promptVersion: llm.promptVersion,
          detail: {
            phase: "supervisor_policy_llm",
            prompt_context: llm.promptContext ?? null,
          },
          latencyMs: llm.latencyMs,
          inputTokens: llm.inputTokens ?? null,
          outputTokens: llm.outputTokens ?? null,
          correlationId: input.correlationId,
          sessionCompanyScope: input.sessionCompanyScope,
        });
        llmByStep.delete(ev.step);
      }
    }

    await insertAgentStepEvent(client, {
      agentSessionId: input.agentSessionId,
      turnId: input.turnId,
      stepIndex: ev.step,
      eventKind: ev.kind,
      detail: ev.detail as Record<string, unknown>,
      sessionCompanyScope: input.sessionCompanyScope,
      correlationId: input.correlationId,
    });
  }

  for (const llm of llmByStep.values()) {
    await insertAgentStepEvent(client, {
      agentSessionId: input.agentSessionId,
      turnId: input.turnId,
      stepIndex: llm.stepIndex,
      eventKind: "supervisor_llm",
      promptVersion: llm.promptVersion,
      detail: {
        phase: "supervisor_policy_llm",
        orphan: true,
        prompt_context: llm.promptContext ?? null,
      },
      latencyMs: llm.latencyMs,
      inputTokens: llm.inputTokens ?? null,
      outputTokens: llm.outputTokens ?? null,
      correlationId: input.correlationId,
      sessionCompanyScope: input.sessionCompanyScope,
    });
  }
}
