import { randomUUID } from "node:crypto";

import { AnthropicClientPart3 } from "@/lib/server/agent-part3/llm/anthropic-client";
import { extractFirstJsonObjectPart3 } from "@/lib/server/agent-part3/parse-model-json";
import { buildAgentPromptPart3 } from "@/lib/server/agent-part3/build-prompt";
import { inferTimeWindowUtcForAgentStatePart3 } from "@/lib/server/agent-part3/time/temporal-context";
import { summarizeTabularResultPart3 } from "@/lib/server/agent-part3/summarize-tool-result";
import type { AgentStatePart3, SqlAgentResult } from "@/lib/server/agent-part3/types";
import type { AgentToolAdaptersPart3 } from "@/lib/server/agent-part3/tools";
import { z } from "zod";

const sqlGenSchema = z.object({
  query: z.string().min(1),
  intent: z.string().min(1),
});

const SQL_JSON = `
Output ONLY valid JSON (no markdown fences):
{ "query": string, "intent": string }
"query" must be a single SELECT (read-only) against the documented tables; include LIMIT. Rows must include company_id when selecting from accounts or ingest_jobs.
`.trim();

/**
 * SQL querying agent: LLM generates read-only SQL; executor enforces company scope.
 */
export async function runSqlAgentPart3(input: {
  state: AgentStatePart3;
  client: AnthropicClientPart3;
  tools: AgentToolAdaptersPart3;
  timeoutMs: number;
  rowLimit: number;
  correlationId: string;
}): Promise<SqlAgentResult> {
  const { state, client, tools, timeoutMs, rowLimit, correlationId } = input;

  if (!state.clarifiedIntent) {
    return {
      tool: "execute_sql_read_only",
      query: "SELECT 1 WHERE false",
      parameters: [],
      row_count: 0,
      result_preview: [],
      summary: summarizeTabularResultPart3({
        intent: "sql_blocked",
        rows: [],
        rowCount: 0,
        elapsedMs: 0,
        error: "Clarified intent required before SQL.",
      }),
      error: "Clarified intent required before SQL.",
    };
  }

  const built = buildAgentPromptPart3({
    agentId: "sql_querying",
    state,
    timeWindowUtc: inferTimeWindowUtcForAgentStatePart3(state) ?? undefined,
  });

  const llm = await client.createMessage({
    promptVersion: built.promptVersion,
    correlationId,
    system: `${built.systemPrompt}\n\n${SQL_JSON}`,
    messages: [
      {
        role: "user",
        content: `${built.userPrompt}\n\nClarified intent:\n${JSON.stringify(state.clarifiedIntent, null, 2)}\n\n${SQL_JSON}`,
      },
    ],
    maxTokens: 1800,
    temperature: 0,
  });

  let gen: z.infer<typeof sqlGenSchema>;
  try {
    gen = sqlGenSchema.parse(extractFirstJsonObjectPart3(llm.text));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      tool: "execute_sql_read_only",
      query: "SELECT 1 WHERE false",
      parameters: [],
      row_count: 0,
      result_preview: [],
      summary: summarizeTabularResultPart3({
        intent: "sql_parse_error",
        rows: [],
        rowCount: 0,
        elapsedMs: 0,
        error: message,
      }),
      error: message,
    };
  }

  const exec = await tools.executeSqlReadOnly({
    query: gen.query,
    timeoutMs,
    rowLimit,
    sessionCompanyScope: state.sessionCompanyScope,
  });

  if ("code" in exec) {
    return {
      tool: "execute_sql_read_only",
      query: gen.query,
      parameters: [],
      row_count: 0,
      result_preview: [],
      summary: summarizeTabularResultPart3({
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
      tool: "execute_sql_read_only",
      query: gen.query,
      parameters: [],
      row_count: 0,
      result_preview: [],
      summary: summarizeTabularResultPart3({
        intent: gen.intent,
        rows: [],
        rowCount: 0,
        elapsedMs: exec.elapsedMs,
        error: exec.error,
      }),
      error: exec.error,
    };
  }

  const summary = summarizeTabularResultPart3({
    intent: gen.intent,
    rows: exec.rows,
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
    raw_result: { rows: exec.rows, row_count: exec.rowCount },
    summary,
  });

  return {
    tool: "execute_sql_read_only",
    query: gen.query,
    parameters: [state.sessionCompanyScope],
    row_count: exec.rowCount,
    result_preview: exec.rows.slice(0, 10),
    summary,
    tcrc_result_id: resultId,
  };
}
