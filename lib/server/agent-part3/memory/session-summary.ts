import type { PoolClient } from "pg";

import { isSemanticMemoryEnabled } from "@/lib/env";
import { getActivePromptTemplatePart3 } from "@/lib/server/agent-part3/prompts/registry";
import {
  getLatestSessionSummaryTurnEnd,
  loadAgentTurnsInRange,
  upsertSessionSummary,
} from "@/lib/server/agent-part3/repositories/agent-repository";
import { AnthropicClientPart3 } from "@/lib/server/agent-part3/llm/anthropic-client";
import { runSemanticExtractionAfterSummary } from "@/lib/server/agent-part3/memory/semantic-extract";

/**
 * Session checkpoint every 10 completed turns (0-based indices 9, 19, …), or ≥10 turns since last summary end.
 */
export function shouldRunSessionSummaryJob(
  currentTurnIndex: number,
  lastSummaryTurnEnd: number | null,
): boolean {
  if (currentTurnIndex < 9) return false;
  if (lastSummaryTurnEnd === null) {
    return true;
  }
  return currentTurnIndex >= lastSummaryTurnEnd + 10;
}

function buildTurnsTranscript(
  turns: Array<{ turn_index: number; user_message: string; assistant_response: string | null }>,
): string {
  return turns
    .map((t) => {
      const a =
        t.assistant_response && t.assistant_response.trim().length > 0
          ? t.assistant_response
          : "(no assistant reply yet)";
      return `--- Turn index ${t.turn_index} ---\nUser: ${t.user_message}\nAssistant: ${a}`;
    })
    .join("\n\n");
}

export type RunSessionSummaryPipelineResult =
  | { ran: false; reason: string }
  | { ran: true; summaryId: string; turnStart: number; turnEnd: number; semanticFactsInserted: number };

/**
 * After a turn completes: optionally summarize turns [start..end], persist `session_summaries`, then semantic extraction.
 */
export async function runSessionSummaryPipelineIfNeeded(
  client: PoolClient,
  input: {
    agentSessionId: string;
    currentTurnIndex: number;
    anthropic: AnthropicClientPart3;
    correlationId: string;
  },
): Promise<RunSessionSummaryPipelineResult> {
  const lastEnd = await getLatestSessionSummaryTurnEnd(client, input.agentSessionId);
  if (!shouldRunSessionSummaryJob(input.currentTurnIndex, lastEnd)) {
    return { ran: false, reason: "not_at_checkpoint" };
  }

  const turnStart = lastEnd === null ? 0 : lastEnd + 1;
  const turnEnd = input.currentTurnIndex;
  if (turnStart > turnEnd) {
    return { ran: false, reason: "invalid_range" };
  }

  const turns = await loadAgentTurnsInRange(client, input.agentSessionId, turnStart, turnEnd);
  if (turns.length === 0) {
    return { ran: false, reason: "no_turn_rows" };
  }

  const template = getActivePromptTemplatePart3("session_summarizer");
  const transcript = buildTurnsTranscript(turns);

  const res = await input.anthropic.createMessage({
    promptVersion: template.version,
    correlationId: input.correlationId,
    system: `${template.skeleton}\n\nWrite a concise checkpoint summary (plain text). Cover user goals, key answers, tools used, and open threads.`,
    messages: [
      {
        role: "user",
        content: `Turn indices covered: ${turnStart} through ${turnEnd} (inclusive).\n\nTranscript:\n${transcript}`,
      },
    ],
    maxTokens: 2500,
    temperature: 0.2,
  });

  const summaryText = res.text.trim();
  if (!summaryText) {
    return { ran: false, reason: "empty_summary" };
  }

  const { id: summaryId } = await upsertSessionSummary(client, {
    agentSessionId: input.agentSessionId,
    turnIndexStart: turnStart,
    turnIndexEnd: turnEnd,
    summaryText,
    summaryJson: {
      model: res.model,
      prompt_version: template.version,
      correlation_id: input.correlationId,
    },
  });

  const { inserted } = isSemanticMemoryEnabled()
    ? await runSemanticExtractionAfterSummary(client, {
        agentSessionId: input.agentSessionId,
        sourceSummaryId: summaryId,
        summaryText,
        anthropic: input.anthropic,
        correlationId: input.correlationId,
      })
    : { inserted: 0 };

  return {
    ran: true,
    summaryId,
    turnStart,
    turnEnd,
    semanticFactsInserted: inserted,
  };
}
