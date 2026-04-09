import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

import type { AgentToolAdaptersPart2 } from "@/lib/server/agent-part2/tools";
import type { ClarifiedIntent, SqlAgentResult, SupervisorDecision } from "@/lib/server/agent-part2/types";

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

function stubTools(overrides: Partial<AgentToolAdaptersPart2>): AgentToolAdaptersPart2 {
  return {
    executeSqlReadOnly: async () => ({ rows: [], rowCount: 0, elapsedMs: 0 }),
    executeCypherReadOnly: async () => ({ records: [], rowCount: 0, elapsedMs: 0 }),
    internetSearch: async () => ({ query: "", snippets: [] }),
    tcrcAdd: async () => ({ resultId: "Rstub" }),
    tcrcGet: async () => null,
    tcrcListOps: async () => [],
    ...overrides,
  };
}
import { runSupervisorTurnPart2 } from "@/lib/server/agent-part2/supervisor";
import { evaluateSufficiencyPart2 } from "@/lib/server/agent-part2/sufficiency";

const summary = {
  intent: "mock",
  stats: { row_count: 1 },
  highlights: [] as string[],
  limitations: [] as string[],
};

function baseState() {
  const companyId = randomUUID();
  return {
    systemType: "stateless_v1" as const,
    requestId: "req-supervisor-p2",
    sessionId: randomUUID(),
    turnId: randomUUID(),
    nowTs: new Date().toISOString(),
    sessionCompanyScope: [companyId],
    userQuery: { text: "How many rows?", ts: new Date().toISOString() },
    toolCallResultCache: { result_ids: [] as string[] },
  };
}

const mockIntent: ClarifiedIntent = {
  objective: "Count widgets",
  constraints: [],
  required_sources: ["sql"],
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
  tcrc_result_id: "Rmock_p2",
};

test("evaluateSufficiencyPart2 flags missing sources", () => {
  const r = evaluateSufficiencyPart2({
    clarifiedIntent: mockIntent,
    fulfilledSources: new Set(),
    tcrcResultIds: [],
  });
  assert.equal(r.sufficient, false);
  assert.ok(r.blockingGaps.some((g) => g.startsWith("missing_source:")));
});

test("runSupervisorTurnPart2 short-circuits on empty company scope", async () => {
  const s = baseState();
  const out = await runSupervisorTurnPart2(
    { ...s, sessionCompanyScope: [] },
    {
      decide: async () =>
        decision({
          next_action: "finalize",
          rationale: "should not run",
          final_response_outline: [],
        }),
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
      },
    },
  );
  assert.match(String(out.stopReason ?? ""), /accessible companies/i);
  assert.equal(out.activeStep, "blocked_empty_scope");
});

test("runSupervisorTurnPart2 completes with mock supervisor + children (clarify → sql → finalize)", async () => {
  const s = baseState();
  let n = 0;
  const dispatches: Array<Record<string, unknown>> = [];

  const out = await runSupervisorTurnPart2(
    { ...s },
    {
      decide: async () => {
        n += 1;
        if (n === 1) {
          return decision({
            next_action: "call_child",
            next_child: "sql_querying",
            rationale: "Need SQL (should force clarifier first)",
          });
        }
        if (n === 2) {
          return decision({
            next_action: "call_child",
            next_child: "sql_querying",
            rationale: "Run SQL",
          });
        }
        return decision({
          next_action: "finalize",
          rationale: "Done",
          final_response_outline: ["Answer"],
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
      },
    },
    {
      maxSteps: 8,
      onStep: (ev) => {
        if (ev.kind === "child_dispatch") {
          dispatches.push(ev.detail);
        }
      },
    },
  );

  assert.equal(out.stopReason, "finalize");
  assert.ok(out.clarifiedIntent);
  assert.deepEqual(out.toolCallResultCache.result_ids, ["Rmock_p2"]);
  const forced = dispatches.find(
    (d) => (d as { forced_clarifier?: boolean }).forced_clarifier === true,
  );
  assert.ok(forced, "first SQL dispatch should force clarifier when intent is missing");
});

test("runSupervisorTurnPart2 respects web search budget", async () => {
  const s = baseState();
  let searches = 0;
  const out = await runSupervisorTurnPart2(
    { ...s },
    {
      decide: async () =>
        decision({
          next_action: "invoke_tool",
          tool_name: "internet_search",
          rationale: "search",
          step_goal: "widgets",
        }),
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
      },
      tools: stubTools({
        internetSearch: async () => {
          searches += 1;
          return { query: "q", snippets: [] };
        },
      }),
    },
    { maxSteps: 4, maxWebSearches: 0 },
  );
  assert.equal(searches, 0);
  assert.equal(out.stopReason, "web_search_budget_exhausted");
});
