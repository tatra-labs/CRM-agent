import test from "node:test";
import assert from "node:assert/strict";

import { buildAgentPromptPart2 } from "@/lib/server/agent-part2/build-prompt";
import type { AgentStatePart2 } from "@/lib/server/agent-part2/types";

function baseState(): AgentStatePart2 {
  return {
    systemType: "stateless_v1",
    requestId: "req_123",
    sessionId: "4e9d13d0-b6f5-4610-9a8b-1f1c4f6ac6fd",
    turnId: "b684069a-5f4d-4f28-aa0b-e2df8564955c",
    nowTs: "2026-03-30T11:00:00.000Z",
    sessionCompanyScope: ["25be4ce1-ed8f-4875-b513-aebd327dcf8d"],
    userQuery: {
      text: "show top CA accounts",
      ts: "2026-03-30T10:59:00.000Z",
    },
    toolCallResultCache: {
      result_ids: ["R1"],
    },
  };
}

test("buildAgentPromptPart2 includes domain pack and runtime injection", () => {
  const prompt = buildAgentPromptPart2({
    agentId: "sql_querying",
    state: baseState(),
    proceduralMemoryText: "Clarify before SQL when ambiguous.",
    companyNameById: {
      "25be4ce1-ed8f-4875-b513-aebd327dcf8d": "Company A",
    },
    tcrcIndex: [{ id: "R1", summary: "Top accounts preview" }],
    timeWindowUtc: {
      start: "2026-03-01T00:00:00.000Z",
      end: "2026-03-31T23:59:59.999Z",
      label: "March 2026",
    },
  });

  assert.equal(prompt.promptVersion, "sql_v1");
  assert.match(prompt.systemPrompt, /\[SQL Domain Pack: Tatra v1\]/);
  assert.match(prompt.userPrompt, /Part 2/);
  assert.match(prompt.userPrompt, /Company A/);
  assert.match(prompt.userPrompt, /tcrc_index:/);
  assert.match(prompt.userPrompt, /R1: Top accounts preview/);
});

test("buildAgentPromptPart2 handles empty scope", () => {
  const s = baseState();
  s.sessionCompanyScope = [];
  const prompt = buildAgentPromptPart2({
    agentId: "supervisor",
    state: s,
  });
  assert.equal(prompt.promptVersion, "supervisor_v1");
  assert.match(prompt.userPrompt, /session_company_scope:\n- <empty>/);
});
