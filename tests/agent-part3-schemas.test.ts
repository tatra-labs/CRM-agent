import test from "node:test";
import assert from "node:assert/strict";

import {
  agentStatePart3Schema,
  clarifiedIntentSchema,
  cypherAgentResultSchema,
  supervisorDecisionSchema,
  sqlAgentResultSchema,
  tcrcAddPayloadSchema,
  tcrcManagementOpSchema,
} from "@/lib/server/agent-part3/types";

test("clarifiedIntentSchema accepts complete payload (part3)", () => {
  const r = clarifiedIntentSchema.safeParse({
    objective: "List accounts",
    constraints: ["CA only"],
    required_sources: ["sql"],
    decomposed_questions: [],
    ambiguity_detected: false,
  });
  assert.equal(r.success, true);
});

test("supervisorDecisionSchema rejects missing rationale (part3)", () => {
  const r = supervisorDecisionSchema.safeParse({
    next_action: "call_child",
    next_child: "question_clarifying",
  });
  assert.equal(r.success, false);
});

test("sqlAgentResultSchema validates summary shape (part3)", () => {
  const r = sqlAgentResultSchema.safeParse({
    tool: "execute_sql_read_only",
    query: "SELECT 1",
    parameters: [],
    row_count: 1,
    result_preview: [],
    summary: {
      intent: "smoke",
      stats: { row_count: 1 },
      highlights: [],
      limitations: [],
    },
  });
  assert.equal(r.success, true);
});

test("cypherAgentResultSchema rejects non-object parameters (part3)", () => {
  const r = cypherAgentResultSchema.safeParse({
    tool: "execute_cypher_read_only",
    query: "RETURN 1",
    parameters: "bad" as unknown,
    row_count: 0,
    result_preview: [],
    summary: {
      intent: "x",
      stats: { row_count: 0 },
      highlights: [],
      limitations: [],
    },
  });
  assert.equal(r.success, false);
});

test("tcrcAddPayloadSchema requires valid company scope UUIDs (part3)", () => {
  const r = tcrcAddPayloadSchema.safeParse({
    session_id: "c66233cb-f5c0-4303-a52a-c57a83383f65",
    turn_id: "d66233cb-f5c0-4303-a52a-c57a83383f66",
    scope_company_ids: ["not-a-uuid"],
    raw_result: {},
    summary: {
      intent: "x",
      stats: { row_count: 0 },
      highlights: [],
      limitations: [],
    },
  });
  assert.equal(r.success, false);
});

test("tcrcManagementOpSchema enforces at least one input id (part3)", () => {
  const r = tcrcManagementOpSchema.safeParse({
    op: "filter",
    input_result_ids: [],
    spec: {},
  });
  assert.equal(r.success, false);
});

test("agentStatePart3Schema accepts minimal stateful state (part3)", () => {
  const r = agentStatePart3Schema.safeParse({
    systemType: "stateful_v2",
    requestId: "req_1",
    turnId: "c66233cb-f5c0-4303-a52a-c57a83383f65",
    nowTs: "2026-03-30T10:20:30.000Z",
    sessionCompanyScope: ["25be4ce1-ed8f-4875-b513-aebd327dcf8d"],
    userQuery: {
      text: "Show top accounts",
      ts: "2026-03-30T10:20:29.000Z",
    },
    toolCallResultCache: {
      result_ids: [],
    },
  });
  assert.equal(r.success, true);
});

test("agentStatePart3Schema rejects stateless system type (part3)", () => {
  const r = agentStatePart3Schema.safeParse({
    systemType: "stateless_v1",
    requestId: "req_1",
    turnId: "c66233cb-f5c0-4303-a52a-c57a83383f65",
    nowTs: "2026-03-30T10:20:30.000Z",
    sessionCompanyScope: ["25be4ce1-ed8f-4875-b513-aebd327dcf8d"],
    userQuery: {
      text: "x",
      ts: "2026-03-30T10:20:29.000Z",
    },
    toolCallResultCache: { result_ids: [] },
  });
  assert.equal(r.success, false);
});

test("agentStatePart3Schema accepts optional memory fields (part3)", () => {
  const r = agentStatePart3Schema.safeParse({
    systemType: "stateful_v2",
    requestId: "req_1",
    sessionId: "a66233cb-f5c0-4303-a52a-c57a83383f60",
    turnId: "c66233cb-f5c0-4303-a52a-c57a83383f65",
    nowTs: "2026-03-30T10:20:30.000Z",
    sessionCompanyScope: ["25be4ce1-ed8f-4875-b513-aebd327dcf8d"],
    userQuery: {
      text: "Same as before",
      ts: "2026-03-30T10:20:29.000Z",
    },
    toolCallResultCache: { result_ids: ["R1"] },
    referralCache: { referent_id: "R1", confidence: 0.9 },
    recentTurns: [
      {
        turn_id: "b66233cb-f5c0-4303-a52a-c57a83383f64",
        user_summary: "asked",
        assistant_summary: "answered",
        ts: "2026-03-30T10:19:00.000Z",
      },
    ],
  });
  assert.equal(r.success, true);
});
