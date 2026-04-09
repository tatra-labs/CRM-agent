import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

import type {
  ClarifiedIntent,
  SqlAgentResult,
  SupervisorDecision,
} from "@/lib/server/agent-part3/types";

function decision(
  partial: Omit<SupervisorDecision, "missing_information" | "needs_more_data"> &
    Partial<Pick<SupervisorDecision, "missing_information" | "needs_more_data">>,
): SupervisorDecision {
  return {
    missing_information: [],
    needs_more_data: false,
    ...partial,
  };
}
import { runSupervisorTurnPart3 } from "@/lib/server/agent-part3/supervisor";

const summary = {
  intent: "mock",
  stats: { row_count: 1 },
  highlights: [] as string[],
  limitations: [] as string[],
};

function baseState() {
  const companyId = randomUUID();
  return {
    systemType: "stateful_v2" as const,
    requestId: "req-supervisor-p3",
    sessionId: randomUUID(),
    turnId: randomUUID(),
    nowTs: new Date().toISOString(),
    sessionCompanyScope: [companyId],
    userQuery: { text: "Follow up on that", ts: new Date().toISOString() },
    toolCallResultCache: { result_ids: [] as string[] },
  };
}

const mockIntent: ClarifiedIntent = {
  objective: "Resolve referent and query graph",
  constraints: [],
  required_sources: ["cypher"],
  decomposed_questions: [],
  ambiguity_detected: false,
};

const mockSql: SqlAgentResult = {
  tool: "execute_sql_read_only",
  query: "SELECT 1",
  parameters: [],
  row_count: 1,
  result_preview: [],
  summary,
  tcrc_result_id: "Rsql_p3",
};

test("runSupervisorTurnPart3 runs referral + tcrc management + finalize", async () => {
  const s = baseState();
  let n = 0;

  const out = await runSupervisorTurnPart3(
    { ...s },
    {
      decide: async () => {
        n += 1;
        if (n === 1) {
          return decision({
            next_action: "call_child",
            next_child: "referral",
            rationale: "Resolve deictic reference",
          });
        }
        if (n === 2) {
          return decision({
            next_action: "call_child",
            next_child: "question_clarifying",
            rationale: "Clarify objective",
          });
        }
        if (n === 3) {
          return decision({
            next_action: "call_child",
            next_child: "cypher_querying",
            rationale: "Run graph read",
          });
        }
        if (n === 4) {
          return decision({
            next_action: "call_child",
            next_child: "tcrc_management",
            rationale: "Merge cached rows",
          });
        }
        return decision({
          next_action: "finalize",
          rationale: "Done",
          final_response_outline: ["Result"],
        });
      },
      children: {
        runClarifier: async () => mockIntent,
        runSqlAgent: async () => mockSql,
        runCypherAgent: async () => ({
          tool: "execute_cypher_read_only",
          query: "MATCH (n) RETURN n LIMIT 1",
          parameters: {},
          row_count: 1,
          result_preview: [],
          summary,
          tcrc_result_id: "Rcypher_p3",
        }),
        runReferral: async () => ({
          resolved: true,
          referent_type: "tool_result",
          referent_id: "Rprev",
          confidence: 0.9,
          explanation: "mock",
        }),
        runTcrcManagement: async () => ({
          ok: true,
          output_result_id: "Rmerged_p3",
        }),
      },
    },
    { maxSteps: 12 },
  );

  assert.equal(out.stopReason, "finalize");
  assert.equal(out.referralCache?.referent_id, "Rprev");
  assert.ok(out.plan && typeof out.plan === "object" && "last_referral" in out.plan);
  assert.ok(
    out.toolCallResultCache.result_ids.includes("Rmerged_p3") ||
      out.toolCallResultCache.result_ids.includes("Rcypher_p3"),
  );
});

test("runSupervisorTurnPart3 updates referralCache only when referral resolves with id", async () => {
  const s = baseState();
  let n = 0;
  const out = await runSupervisorTurnPart3(
    { ...s },
    {
      decide: async () => {
        n += 1;
        if (n === 1) {
          return decision({
            next_action: "call_child",
            next_child: "referral",
            rationale: "Try referral",
          });
        }
        return decision({
          next_action: "stop",
          rationale: "Stop early",
        });
      },
      children: {
        runClarifier: async () => mockIntent,
        runSqlAgent: async () => mockSql,
        runCypherAgent: async () => ({
          tool: "execute_cypher_read_only",
          query: "RETURN 1",
          parameters: {},
          row_count: 0,
          result_preview: [],
          summary,
        }),
        runReferral: async () => ({
          resolved: false,
          explanation: "unresolved",
        }),
        runTcrcManagement: async () => ({ ok: false, error: "noop" }),
      },
    },
  );
  assert.equal(out.referralCache, undefined);
  assert.equal(out.stopReason, "stop");
});
