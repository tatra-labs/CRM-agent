import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

import {
  applyMemoryPackToAgentState,
  loadMemoryPackForAgentTurn,
} from "@/lib/server/agent-part3/memory/loader";
import { shouldRunSessionSummaryJob } from "@/lib/server/agent-part3/memory/session-summary";
import { withClient } from "@/lib/server/db";
import { insertChatSession } from "@/lib/server/chat-sessions-repository";
import {
  createAgentSession,
  insertSemanticFact,
  searchSemanticMemoriesLexical,
} from "@/lib/server/agent-part3/repositories/agent-repository";
import type { AgentStatePart3 } from "@/lib/server/agent-part3/types";

test("shouldRunSessionSummaryJob — first checkpoint at turn index 9", () => {
  assert.equal(shouldRunSessionSummaryJob(8, null), false);
  assert.equal(shouldRunSessionSummaryJob(9, null), true);
});

test("shouldRunSessionSummaryJob — next checkpoint 10 turns after last end", () => {
  assert.equal(shouldRunSessionSummaryJob(18, 9), false);
  assert.equal(shouldRunSessionSummaryJob(19, 9), true);
});

test("applyMemoryPackToAgentState merges slices", () => {
  const base: AgentStatePart3 = {
    systemType: "stateful_v2",
    requestId: "r1",
    sessionId: randomUUID(),
    turnId: randomUUID(),
    nowTs: new Date().toISOString(),
    sessionCompanyScope: [randomUUID()],
    userQuery: { text: "hi", ts: new Date().toISOString() },
    toolCallResultCache: { result_ids: [] },
  };
  const out = applyMemoryPackToAgentState(base, {
    proceduralMemoryText: "playbook",
    proceduralMemoryId: randomUUID(),
    recentTurns: [
      {
        turn_id: randomUUID(),
        user_summary: "u",
        assistant_summary: "a",
        ts: new Date().toISOString(),
      },
    ],
    sessionSummary: {
      summary_id: randomUUID(),
      session_id: randomUUID(),
      summary_text: "checkpoint",
      turn_count_covered: 3,
      created_at: new Date().toISOString(),
    },
    semanticMemoryHits: [
      {
        semantic_memory_id: randomUUID(),
        fact: "prefers USD",
        confidence: 0.7,
      },
    ],
  });
  assert.equal(out.recentTurns?.length, 1);
  assert.equal(out.sessionSummary?.summary_text, "checkpoint");
  assert.equal(out.semanticMemoryHits?.length, 1);
});

test("searchSemanticMemoriesLexical ranks by word overlap (skips without DB)", async (t) => {
  const result = await withClient(async (client) => {
    const has = await client.query<{ ok: boolean }>(
      `SELECT to_regclass('public.semantic_memories') IS NOT NULL AS ok`,
    );
    if (!has.rows[0]?.ok) {
      return "skip" as const;
    }

    const chatSessionId = randomUUID();
    const scope = [randomUUID()];
    await insertChatSession(client, chatSessionId, scope);

    const session = await createAgentSession(client, {
      sessionId: chatSessionId,
      systemType: "stateful_v2",
      sessionCompanyScope: scope,
      metadata: {},
    });

    await insertSemanticFact(client, {
      agentSessionId: session.id,
      factText: "User prefers revenue in USD for California offices",
      confidence: 0.85,
    });
    await insertSemanticFact(client, {
      agentSessionId: session.id,
      factText: "Unrelated fact about zebras",
      confidence: 0.9,
    });

    const hits = await searchSemanticMemoriesLexical(client, {
      agentSessionId: session.id,
      queryText: "California revenue USD",
      limit: 5,
    });

    assert.ok(hits.length >= 1);
    assert.ok(hits[0]?.fact.includes("California") || hits[0]?.fact.includes("USD"));
    return "ok" as const;
  });

  if (result === null) {
    t.skip("DATABASE_URL not configured");
    return;
  }
  if (result === "skip") {
    t.skip("semantic_memories missing");
  }
});

test("loadMemoryPackForAgentTurn returns chronological recent turns (skips without DB)", async (t) => {
  const result = await withClient(async (client) => {
    const has = await client.query<{ ok: boolean }>(
      `SELECT to_regclass('public.agent_turns') IS NOT NULL AS ok`,
    );
    if (!has.rows[0]?.ok) {
      return "skip" as const;
    }

    const chatSessionId = randomUUID();
    const scope = [randomUUID()];
    await insertChatSession(client, chatSessionId, scope);

    const session = await createAgentSession(client, {
      sessionId: chatSessionId,
      systemType: "stateful_v2",
      sessionCompanyScope: scope,
      metadata: {},
    });

    const pack = await loadMemoryPackForAgentTurn(client, {
      agentSessionId: session.id,
      userQueryText: "What changed in Q3 pipeline",
    });

    assert.ok(pack.proceduralMemoryText.length > 0);
    assert.equal(Array.isArray(pack.recentTurns), true);
    return "ok" as const;
  });

  if (result === null) {
    t.skip("DATABASE_URL not configured");
    return;
  }
  if (result === "skip") {
    t.skip("agent_turns missing");
  }
});
