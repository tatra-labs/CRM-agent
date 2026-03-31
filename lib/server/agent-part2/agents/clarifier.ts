import { AnthropicClientPart2 } from "@/lib/server/agent-part2/llm/anthropic-client";
import { extractFirstJsonObject } from "@/lib/server/agent-part2/parse-model-json";
import { buildAgentPromptPart2 } from "@/lib/server/agent-part2/build-prompt";
import { inferTimeWindowUtcForAgentStatePart2 } from "@/lib/server/agent-part2/time/temporal-context";
import {
  clarifiedIntentSchema,
  type AgentStatePart2,
  type ClarifiedIntent,
} from "@/lib/server/agent-part2/types";
import type { AgentToolAdaptersPart2 } from "@/lib/server/agent-part2/tools";
import { z } from "zod";

const clarifierModelOutputSchema = clarifiedIntentSchema.extend({
  web_search_queries: z.array(z.string()).max(3).default([]),
});

const JSON_ONLY = `
Respond with a single JSON object only (no markdown fences) matching this shape:
{
  "objective": string,
  "constraints": string[],
  "required_sources": ("sql"|"cypher"|"web")[],
  "decomposed_questions": string[],
  "time_window_hint"?: string,
  "ambiguity_detected": boolean,
  "clarification_question"?: string,
  "web_search_queries": string[]
}
Use "web_search_queries" (max 3) when brief external facts are needed before choosing sources; otherwise [].
`.trim();

/**
 * Question clarifying agent: LLM structured intent + optional Tavily-backed web search (budgeted).
 */
export async function runClarifierAgentPart2(input: {
  state: AgentStatePart2;
  client: AnthropicClientPart2;
  tools: AgentToolAdaptersPart2;
  maxWebSearches: number;
  correlationId: string;
}): Promise<ClarifiedIntent> {
  const { state, client, tools, maxWebSearches, correlationId } = input;

  const built = buildAgentPromptPart2({
    agentId: "question_clarifying",
    state,
    timeWindowUtc: inferTimeWindowUtcForAgentStatePart2(state) ?? undefined,
  });

  const pass1 = await client.createMessage({
    promptVersion: built.promptVersion,
    correlationId,
    system: `${built.systemPrompt}\n\n${JSON_ONLY}`,
    messages: [{ role: "user", content: `${built.userPrompt}\n\n${JSON_ONLY}` }],
    maxTokens: 2500,
    temperature: 0,
  });

  const raw1 = extractFirstJsonObject(pass1.text);
  const parsed1 = clarifierModelOutputSchema.parse(raw1);
  const { web_search_queries, ...intentRest } = parsed1;

  let webContext = "";
  let used = 0;
  for (const q of web_search_queries) {
    if (!q.trim() || used >= maxWebSearches) break;
    const r = await tools.internetSearch({
      query: q.trim(),
      budget: { maxCalls: maxWebSearches, maxResults: 8 },
    });
    used += 1;
    const lines = r.snippets.map((s) => `- (${s.title}) ${s.snippet}`).join("\n");
    webContext += `\n[Query: ${q}]\n${lines}\n`;
  }

  if (!webContext.trim()) {
    return clarifiedIntentSchema.parse(intentRest);
  }

  const pass2 = await client.createMessage({
    promptVersion: `${built.promptVersion}_refine`,
    correlationId,
    system: `${built.systemPrompt}\n\nProduce final JSON only for ClarifiedIntent (no web_search_queries field).`,
    messages: [
      {
        role: "user",
        content: `${built.userPrompt}

[Web snippets — use only as hints]
${webContext}

Emit final JSON with keys: objective, constraints, required_sources, decomposed_questions, time_window_hint?, ambiguity_detected, clarification_question?`,
      },
    ],
    maxTokens: 2500,
    temperature: 0,
  });

  const raw2 = extractFirstJsonObject(pass2.text);
  return clarifiedIntentSchema.parse(raw2);
}
