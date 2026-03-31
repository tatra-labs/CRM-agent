import { buildAgentPromptPart3 } from "@/lib/server/agent-part3/build-prompt";
import { AnthropicClientPart3 } from "@/lib/server/agent-part3/llm/anthropic-client";
import { extractFirstJsonObjectPart3 } from "@/lib/server/agent-part3/parse-model-json";
import { SUPERVISOR_PROCEDURAL_MEMORY_PART3_V1 } from "@/lib/server/agent-part3/prompts/procedural-supervisor";
import { evaluateSufficiencyPart3 } from "@/lib/server/agent-part3/sufficiency";
import type { SupervisorDecideContextPart3 } from "@/lib/server/agent-part3/supervisor";
import type { TcrcServicePart3 } from "@/lib/server/agent-part3/tcrc-service";
import { inferTimeWindowUtcForAgentStatePart3 } from "@/lib/server/agent-part3/time/temporal-context";
import {
  supervisorDecisionSchema,
  type AgentStatePart3,
  type SupervisorDecision,
} from "@/lib/server/agent-part3/types";

const DECISION_JSON = `
Respond with a single JSON object only (no markdown fences) matching this shape:
{
  "next_action": "call_child" | "invoke_tool" | "ask_user" | "finalize" | "stop",
  "next_child": "supervisor" | "question_clarifying" | "sql_querying" | "cypher_querying" | "referral" | "tcrc_management",
  "tool_name": "execute_sql_read_only" | "execute_cypher_read_only" | "internet_search" | "tcrc_add" | "tcrc_get" | "tcrc_list_ops",
  "rationale": string,
  "step_goal": string,
  "missing_information": string[],
  "needs_more_data": boolean,
  "final_response_outline": string[]
}
Rules:
- For call_child, set next_child; omit tool_name unless also invoking a tool in same step (prefer one action).
- For invoke_tool, set tool_name to internet_search only (supervisor invokes web search directly).
- Use ask_user when mandatory inputs are missing; list them in missing_information.
- Use finalize when you have enough to answer; put bullet outline in final_response_outline.
- Respect step budget: prefer fewer hops; use referral when the user references prior results.
`.trim();

/**
 * LLM-backed supervisor policy for Part 3 (stateful).
 */
export async function runSupervisorDecisionLlmPart3(input: {
  state: AgentStatePart3;
  client: AnthropicClientPart3;
  correlationId: string;
  ctx: SupervisorDecideContextPart3;
  proceduralMemoryText?: string;
  tcrc: TcrcServicePart3;
  /** Phase 10: token/latency for `agent_step_events` (no prompt text). */
  onAfterLlm?: (span: {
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
  }) => void | Promise<void>;
}): Promise<SupervisorDecision> {
  const { state, client, correlationId, ctx, proceduralMemoryText, tcrc, onAfterLlm } = input;

  const recent = await tcrc.listRecent(20);
  const tcrcIndex = recent.map((e) => {
    const summ = e.summary_payload;
    const intent =
      summ && typeof summ === "object" && summ !== null && "intent" in summ
        ? String((summ as { intent?: unknown }).intent ?? e.result_type)
        : e.result_type;
    return { id: e.id, summary: intent };
  });

  const suff = evaluateSufficiencyPart3({
    clarifiedIntent: state.clarifiedIntent,
    fulfilledSources: ctx.fulfilledSources,
    tcrcResultIds: state.toolCallResultCache.result_ids,
  });

  const built = buildAgentPromptPart3({
    agentId: "supervisor",
    state,
    proceduralMemoryText: proceduralMemoryText ?? SUPERVISOR_PROCEDURAL_MEMORY_PART3_V1,
    timeWindowUtc: inferTimeWindowUtcForAgentStatePart3(state) ?? undefined,
    tcrcIndex,
  });

  const loopContext = `
[Loop context]
step_index: ${ctx.step}
web_searches_used: ${ctx.webSearchCount}
fulfilled_sources: ${[...ctx.fulfilledSources].join(", ") || "none"}
sufficiency: ${JSON.stringify(suff)}
`.trim();

  const promptVersion = `${built.promptVersion}_decide`;
  const startedLlm = Date.now();
  const res = await client.createMessage({
    promptVersion,
    correlationId,
    system: `${built.systemPrompt}\n\n${DECISION_JSON}`,
    messages: [
      {
        role: "user",
        content: `${built.userPrompt}\n\n${loopContext}\n\n${DECISION_JSON}`,
      },
    ],
    maxTokens: 2000,
    temperature: 0,
  });

  const latencyMs = Date.now() - startedLlm;
  await onAfterLlm?.({
    stepIndex: ctx.step,
    promptVersion,
    latencyMs,
    inputTokens: res.usage?.inputTokens,
    outputTokens: res.usage?.outputTokens,
    promptContext: {
      systemPrompt: built.systemPrompt,
      userPrompt: built.userPrompt,
      loopContext,
    },
  });

  const raw = extractFirstJsonObjectPart3(res.text);
  return supervisorDecisionSchema.parse(raw);
}
