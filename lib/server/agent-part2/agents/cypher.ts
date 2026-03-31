import { randomUUID } from "node:crypto";

import { AnthropicClientPart2 } from "@/lib/server/agent-part2/llm/anthropic-client";
import { extractFirstJsonObject } from "@/lib/server/agent-part2/parse-model-json";
import { buildAgentPromptPart2 } from "@/lib/server/agent-part2/build-prompt";
import { inferTimeWindowUtcForAgentStatePart2 } from "@/lib/server/agent-part2/time/temporal-context";
import { summarizeTabularResult } from "@/lib/server/agent-part2/summarize-tool-result";
import type { AgentStatePart2, CypherAgentResult } from "@/lib/server/agent-part2/types";
import type { AgentToolAdaptersPart2 } from "@/lib/server/agent-part2/tools";
import { z } from "zod";

const cypherGenSchema = z.object({
  query: z.string().min(1),
  intent: z.string().min(1),
});

const CYPHER_JSON = `
Output ONLY valid JSON (no markdown fences):
{ "query": string, "intent": string }
The Cypher must be read-only and MUST include parameter $scope (list of company UUIDs) and filter using it (e.g. WHERE n.company_id IN $scope or similar).
`.trim();

/**
 * Cypher querying agent: LLM generates graph read; executor binds $scope from session.
 */
export async function runCypherAgentPart2(input: {
  state: AgentStatePart2;
  client: AnthropicClientPart2;
  tools: AgentToolAdaptersPart2;
  timeoutMs: number;
  rowLimit: number;
  correlationId: string;
}): Promise<CypherAgentResult> {
  const { state, client, tools, timeoutMs, rowLimit, correlationId } = input;

  if (!state.clarifiedIntent) {
    return {
      tool: "execute_cypher_read_only",
      query: "RETURN 1 AS n",
      parameters: {},
      row_count: 0,
      result_preview: [],
      summary: summarizeTabularResult({
        intent: "cypher_blocked",
        rows: [],
        rowCount: 0,
        elapsedMs: 0,
        error: "Clarified intent required before Cypher.",
      }),
      error: "Clarified intent required before Cypher.",
    };
  }

  const built = buildAgentPromptPart2({
    agentId: "cypher_querying",
    state,
    timeWindowUtc: inferTimeWindowUtcForAgentStatePart2(state) ?? undefined,
  });

  const llm = await client.createMessage({
    promptVersion: built.promptVersion,
    correlationId,
    system: `${built.systemPrompt}\n\n${CYPHER_JSON}`,
    messages: [
      {
        role: "user",
        content: `${built.userPrompt}\n\nClarified intent:\n${JSON.stringify(state.clarifiedIntent, null, 2)}\n\n${CYPHER_JSON}`,
      },
    ],
    maxTokens: 1800,
    temperature: 0,
  });

  let gen: z.infer<typeof cypherGenSchema>;
  try {
    gen = cypherGenSchema.parse(extractFirstJsonObject(llm.text));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      tool: "execute_cypher_read_only",
      query: "",
      parameters: {},
      row_count: 0,
      result_preview: [],
      summary: summarizeTabularResult({
        intent: "cypher_parse_error",
        rows: [],
        rowCount: 0,
        elapsedMs: 0,
        error: message,
      }),
      error: message,
    };
  }

  const exec = await tools.executeCypherReadOnly({
    query: gen.query,
    timeoutMs,
    rowLimit,
    sessionCompanyScope: state.sessionCompanyScope,
  });

  if ("code" in exec) {
    return {
      tool: "execute_cypher_read_only",
      query: gen.query,
      parameters: { scope: state.sessionCompanyScope },
      row_count: 0,
      result_preview: [],
      summary: summarizeTabularResult({
        intent: gen.intent,
        rows: [],
        rowCount: 0,
        elapsedMs: 0,
        error: exec.message,
      }),
      error: exec.message,
    };
  }

  if (exec.error) {
    return {
      tool: "execute_cypher_read_only",
      query: gen.query,
      parameters: { scope: state.sessionCompanyScope },
      row_count: 0,
      result_preview: [],
      summary: summarizeTabularResult({
        intent: gen.intent,
        rows: [],
        rowCount: 0,
        elapsedMs: exec.elapsedMs,
        error: exec.error,
      }),
      error: exec.error,
    };
  }

  const summary = summarizeTabularResult({
    intent: gen.intent,
    rows: exec.records,
    rowCount: exec.rowCount,
    elapsedMs: exec.elapsedMs,
  });

  const sessionId = state.sessionId ?? randomUUID();
  const turnId = state.turnId;
  const { resultId } = await tools.tcrcAdd({
    session_id: sessionId,
    turn_id: turnId,
    source_tool_call_id: randomUUID(),
    scope_company_ids: state.sessionCompanyScope,
    raw_result: { records: exec.records, row_count: exec.rowCount },
    summary,
  });

  return {
    tool: "execute_cypher_read_only",
    query: gen.query,
    parameters: { scope: state.sessionCompanyScope },
    row_count: exec.rowCount,
    result_preview: exec.records.slice(0, 10),
    summary,
    tcrc_result_id: resultId,
  };
}
