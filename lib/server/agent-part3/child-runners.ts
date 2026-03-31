import type { PoolClient } from "pg";

import type { AnthropicClientPart3 } from "@/lib/server/agent-part3/llm/anthropic-client";
import { runClarifierAgentPart3 } from "@/lib/server/agent-part3/agents/clarifier";
import { runCypherAgentPart3 } from "@/lib/server/agent-part3/agents/cypher";
import { runReferralAgentPart3 } from "@/lib/server/agent-part3/agents/referral";
import { runSqlAgentPart3 } from "@/lib/server/agent-part3/agents/sql";
import { runTcrcManagementAgentPart3 } from "@/lib/server/agent-part3/agents/tcrc-management";
import type { SupervisorChildDepsPart3 } from "@/lib/server/agent-part3/dispatcher";
import type { TcrcServicePart3 } from "@/lib/server/agent-part3/tcrc-service";
import type { AgentToolAdaptersPart3 } from "@/lib/server/agent-part3/tools";

const DEFAULT_SQL_TIMEOUT_MS = 30_000;
const DEFAULT_ROW_LIMIT = 100;

/** Wires Part 3 child agents into the supervisor dispatcher (incl. referral + TCRC management). */
export function createPart3ChildRunners(input: {
  client: AnthropicClientPart3;
  tools: AgentToolAdaptersPart3;
  tcrc: TcrcServicePart3;
  correlationId: string;
  maxClarifierWebSearches?: number;
  sqlTimeoutMs?: number;
  rowLimit?: number;
  referralContext?: {
    tx: PoolClient;
    agentSessionId: string;
    turnId: string;
  };
}): SupervisorChildDepsPart3 {
  const {
    client,
    tools,
    tcrc,
    correlationId,
    maxClarifierWebSearches = 6,
    sqlTimeoutMs = DEFAULT_SQL_TIMEOUT_MS,
    rowLimit = DEFAULT_ROW_LIMIT,
    referralContext,
  } = input;

  const referralCtx = referralContext
    ? {
        tcrc,
        tx: referralContext.tx,
        agentSessionId: referralContext.agentSessionId,
        turnId: referralContext.turnId,
      }
    : undefined;

  return {
    runClarifier: (state) =>
      runClarifierAgentPart3({
        state,
        client,
        tools,
        maxWebSearches: maxClarifierWebSearches,
        correlationId,
      }),
    runSqlAgent: (state) =>
      runSqlAgentPart3({
        state,
        client,
        tools,
        timeoutMs: sqlTimeoutMs,
        rowLimit,
        correlationId,
      }),
    runCypherAgent: (state) =>
      runCypherAgentPart3({
        state,
        client,
        tools,
        timeoutMs: sqlTimeoutMs,
        rowLimit,
        correlationId,
      }),
    runReferral: (state) => runReferralAgentPart3(state, referralCtx),
    runTcrcManagement: (state) =>
      runTcrcManagementAgentPart3({ state, client, tcrc, correlationId }),
  };
}
