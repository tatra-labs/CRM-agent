import test from "node:test";
import assert from "node:assert/strict";

import { buildAgentPromptPart3 } from "@/lib/server/agent-part3/build-prompt";
import { listPromptTemplatesPart3 } from "@/lib/server/agent-part3/prompts/registry";
import type { AgentStatePart3 } from "@/lib/server/agent-part3/types";

function baseState(): AgentStatePart3 {
  return {
    systemType: "stateful_v2",
    requestId: "req_123",
    sessionId: "4e9d13d0-b6f5-4610-9a8b-1f1c4f6ac6fd",
    turnId: "b684069a-5f4d-4f28-aa0b-e2df8564955c",
    nowTs: "2026-03-30T11:00:00.000Z",
    sessionCompanyScope: ["25be4ce1-ed8f-4875-b513-aebd327dcf8d"],
    userQuery: {
      text: "filter former result to CA",
      ts: "2026-03-30T10:59:00.000Z",
    },
    toolCallResultCache: { result_ids: ["R1"] },
  };
}

test("buildAgentPromptPart3 includes memory and referral blocks", () => {
  const prompt = buildAgentPromptPart3({
    agentId: "question_clarifying",
    state: {
      ...baseState(),
      recentTurns: [
        {
          turn_id: "c1111111-1111-4111-8111-111111111111",
          user_summary: "prior ask",
          assistant_summary: "prior answer",
          ts: "2026-03-30T10:50:00.000Z",
        },
      ],
      sessionSummary: {
        summary_id: "d2222222-2222-4222-8222-222222222222",
        session_id: "4e9d13d0-b6f5-4610-9a8b-1f1c4f6ac6fd",
        summary_text: "Session checkpoint text.",
        turn_count_covered: 5,
        created_at: "2026-03-30T10:55:00.000Z",
      },
      semanticMemoryHits: [
        {
          semantic_memory_id: "e3333333-3333-4333-8333-333333333333",
          fact: "User prefers USD",
          confidence: 0.7,
        },
      ],
    },
    proceduralMemoryText: "Use referral before clarify when deictic.",
    referralResolution: {
      referentId: "R1",
      confidence: 0.88,
      explanation: "Points to last SQL result",
    },
    companyNameById: {
      "25be4ce1-ed8f-4875-b513-aebd327dcf8d": "Co A",
    },
  });

  assert.equal(prompt.promptVersion, "clarifier_v1");
  assert.match(prompt.systemPrompt, /Question Clarifying/);
  assert.match(prompt.userPrompt, /Part 3/);
  assert.match(prompt.userPrompt, /referral_resolution:/);
  assert.match(prompt.userPrompt, /recent_turn_summaries:/);
  assert.match(prompt.userPrompt, /Session checkpoint/);
  assert.match(prompt.userPrompt, /semantic_memory_hits:/);
  assert.match(prompt.userPrompt, /User prefers USD/);
});

test("listPromptTemplatesPart3 includes summarizer", () => {
  const ids = listPromptTemplatesPart3().map((t) => t.agentId);
  assert.ok(ids.includes("session_summarizer"));
  assert.ok(ids.includes("semantic_extractor"));
});
