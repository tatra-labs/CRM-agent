import type { AnthropicClientPart2 } from "@/lib/server/agent-part2/llm/anthropic-client";
import { runClarifierAgentPart2 } from "@/lib/server/agent-part2/agents/clarifier";
import { runCypherAgentPart2 } from "@/lib/server/agent-part2/agents/cypher";
import { runSqlAgentPart2 } from "@/lib/server/agent-part2/agents/sql";
import type { SupervisorChildDepsPart2 } from "@/lib/server/agent-part2/dispatcher";
import type { AgentToolAdaptersPart2 } from "@/lib/server/agent-part2/tools";

const DEFAULT_SQL_TIMEOUT_MS = 30_000;
const DEFAULT_ROW_LIMIT = 100;

/** Wires Phase 4 child agents into the Phase 3 supervisor dispatcher. */
export function createPart2ChildRunners(input: {
  client: AnthropicClientPart2;
  tools: AgentToolAdaptersPart2;
  correlationId: string;
  maxClarifierWebSearches?: number;
  sqlTimeoutMs?: number;
  rowLimit?: number;
}): SupervisorChildDepsPart2 {
  const {
    client,
    tools,
    correlationId,
    maxClarifierWebSearches = 6,
    sqlTimeoutMs = DEFAULT_SQL_TIMEOUT_MS,
    rowLimit = DEFAULT_ROW_LIMIT,
  } = input;

  return {
    runClarifier: (state) =>
      runClarifierAgentPart2({
        state,
        client,
        tools,
        maxWebSearches: maxClarifierWebSearches,
        correlationId,
      }),
    runSqlAgent: (state) =>
      runSqlAgentPart2({
        state,
        client,
        tools,
        timeoutMs: sqlTimeoutMs,
        rowLimit,
        correlationId,
      }),
    runCypherAgent: (state) =>
      runCypherAgentPart2({
        state,
        client,
        tools,
        timeoutMs: sqlTimeoutMs,
        rowLimit,
        correlationId,
      }),
  };
}
