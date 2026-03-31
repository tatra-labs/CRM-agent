import { AnthropicClientPart2 } from "@/lib/server/agent-part2/llm/anthropic-client";
import { extractFirstJsonObject } from "@/lib/server/agent-part2/parse-model-json";
import { buildAgentPromptPart2 } from "@/lib/server/agent-part2/build-prompt";
import { inferTimeWindowUtcForAgentStatePart2 } from "@/lib/server/agent-part2/time/temporal-context";
import type { TcrcManagementChildResultPart2 } from "@/lib/server/agent-part2/dispatcher";
import type { AgentStatePart2 } from "@/lib/server/agent-part2/types";
import { tcrcManagementOpSchema } from "@/lib/server/agent-part2/types";
import type { TcrcServicePart2 } from "@/lib/server/agent-part2/tcrc-service";

const JSON_INSTRUCTION = `
Output ONLY valid JSON (no markdown fences) with keys:
- "op": "filter" | "project" | "union" | "aggregate"
- "input_result_ids": string[] — TCRC ids from the index (union: at least two; others: exactly one in v1)
- "spec": object — filter: { "where": { field: value } }; project: { "fields": string[] }; union: {}; aggregate: { "kind": "count"|"sum", "field"?: string for sum }

Do not invent ids; only use ids listed in the TCRC index.
`.trim();

/**
 * TCRC Management agent (Part 2): LLM chooses op + spec; service executes deterministically and records lineage.
 */
export async function runTcrcManagementAgentPart2(input: {
  state: AgentStatePart2;
  client: AnthropicClientPart2;
  tcrc: TcrcServicePart2;
  correlationId: string;
}): Promise<TcrcManagementChildResultPart2> {
  const { state, client, tcrc, correlationId } = input;
  const sessionId = state.sessionId;
  if (!sessionId) {
    return { ok: false, error: "sessionId is required for TCRC management" };
  }

  const recent = tcrc.listRecent(sessionId, 20);
  if (recent.length === 0) {
    return { ok: false, error: "No TCRC entries in session" };
  }

  const tcrcIndex = recent.map((e) => ({
    id: e.id,
    summary: `${e.summary.intent} (~${e.summary.stats.row_count} rows)`,
  }));

  const built = buildAgentPromptPart2({
    agentId: "tcrc_management",
    state,
    tcrcIndex,
    timeWindowUtc: inferTimeWindowUtcForAgentStatePart2(state) ?? undefined,
  });

  const llm = await client.createMessage({
    promptVersion: built.promptVersion,
    correlationId,
    system: `${built.systemPrompt}\n\n${JSON_INSTRUCTION}`,
    messages: [
      {
        role: "user",
        content: `${built.userPrompt}

[TCRC index]
${tcrcIndex.map((x) => `- ${x.id}: ${x.summary}`).join("\n")}

${JSON_INSTRUCTION}`,
      },
    ],
    maxTokens: 1500,
    temperature: 0,
  });

  let plan: ReturnType<typeof tcrcManagementOpSchema.parse>;
  try {
    const raw = extractFirstJsonObject(llm.text);
    plan = tcrcManagementOpSchema.parse(raw);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return { ok: false, error: message };
  }

  const out = tcrc.applyManagementFromSpec({
    sessionId,
    turnId: state.turnId,
    scopeCompanyIds: state.sessionCompanyScope,
    plan,
  });

  if (!out.ok || !out.outputResultId) {
    return { ok: false, error: out.error ?? "applyManagement failed" };
  }
  return { ok: true, output_result_id: out.outputResultId };
}
