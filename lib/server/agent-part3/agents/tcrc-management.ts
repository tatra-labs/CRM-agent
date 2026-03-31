import { AnthropicClientPart3 } from "@/lib/server/agent-part3/llm/anthropic-client";
import { extractFirstJsonObjectPart3 } from "@/lib/server/agent-part3/parse-model-json";
import { buildAgentPromptPart3 } from "@/lib/server/agent-part3/build-prompt";
import { inferTimeWindowUtcForAgentStatePart3 } from "@/lib/server/agent-part3/time/temporal-context";
import type { TcrcManagementChildResultPart3 } from "@/lib/server/agent-part3/dispatcher";
import type { AgentStatePart3 } from "@/lib/server/agent-part3/types";
import { tcrcManagementOpSchema } from "@/lib/server/agent-part3/types";
import type { TcrcServicePart3 } from "@/lib/server/agent-part3/tcrc-service";

const JSON_INSTRUCTION = `
Output ONLY valid JSON (no markdown fences) with keys:
- "op": "filter" | "project" | "union" | "aggregate"
- "input_result_ids": string[] — UUID TCRC ids from the index (union: at least two; others: exactly one in v1)
- "spec": object — filter: { "where": { field: value } }; project: { "fields": string[] }; union: {}; aggregate: { "kind": "count"|"sum", "field"?: string for sum }

Use only ids from the TCRC index below.
`.trim();

export async function runTcrcManagementAgentPart3(input: {
  state: AgentStatePart3;
  client: AnthropicClientPart3;
  tcrc: TcrcServicePart3;
  correlationId: string;
}): Promise<TcrcManagementChildResultPart3> {
  const { state, client, tcrc, correlationId } = input;

  const recent = await tcrc.listRecent(20);
  if (recent.length === 0) {
    return { ok: false, error: "No TCRC entries in session" };
  }

  const tcrcIndex = recent.map((e) => {
    const summ = e.summary_payload;
    const intent =
      summ && typeof summ === "object" && summ !== null && "intent" in summ
        ? String((summ as { intent?: unknown }).intent ?? e.result_type)
        : e.result_type;
    return { id: e.id, summary: intent };
  });

  const built = buildAgentPromptPart3({
    agentId: "tcrc_management",
    state,
    tcrcIndex: tcrcIndex.map((x) => ({ id: x.id, summary: x.summary })),
    timeWindowUtc: inferTimeWindowUtcForAgentStatePart3(state) ?? undefined,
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
    const raw = extractFirstJsonObjectPart3(llm.text);
    plan = tcrcManagementOpSchema.parse(raw);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return { ok: false, error: message };
  }

  const out = await tcrc.applyManagementFromSpec({
    turnId: state.turnId,
    scopeCompanyIds: state.sessionCompanyScope,
    plan,
  });

  if (!out.ok || !out.outputResultId) {
    return { ok: false, error: out.error ?? "applyManagement failed" };
  }
  return { ok: true, output_result_id: out.outputResultId };
}
