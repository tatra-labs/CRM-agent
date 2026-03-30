import { randomUUID } from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";

import { withClient } from "@/lib/server/db";
import { insertChatSession } from "@/lib/server/chat-sessions-repository";
import {
  appendMessage,
  createAgentSession,
  getTcrcEntryById,
  insertSemanticFacts,
  insertTcrcEntry,
  insertTurn,
  loadRecentTurnSummaries,
  loadSessionSummary,
  recordToolCall,
  upsertReferral,
  upsertSessionSummary,
  withTransaction,
} from "@/lib/server/agent-part3/repositories/agent-repository";

test("Part 3 persistence roundtrip (skips without DB or migration)", async () => {
  const result = await withClient(async (client) => {
    const has = await client.query<{ ok: boolean }>(
      `SELECT to_regclass('public.agent_sessions') IS NOT NULL AS ok`,
    );
    if (!has.rows[0]?.ok) {
      return { skipped: true as const };
    }

    const sessionId = randomUUID();
    await insertChatSession(client, sessionId, []);

    const session = await createAgentSession(client, {
      sessionId,
      systemType: "stateful_v2",
      sessionCompanyScope: [],
      metadata: { test: true },
    });

    const out = await withTransaction(client, async (tx) => {
      const turn = await insertTurn(tx, {
        agentSessionId: session.id,
        turnIndex: 0,
        userMessage: "Hello",
        userMessageTs: new Date("2026-03-30T10:20:29.000Z"),
      });

      await appendMessage(tx, {
        agentSessionId: session.id,
        turnId: turn.id,
        turnIndex: 0,
        role: "user",
        content: "Hello",
        ts: new Date("2026-03-30T10:20:29.000Z"),
      });

      const toolCall = await recordToolCall(tx, {
        agentSessionId: session.id,
        turnId: turn.id,
        toolName: "internet_search",
        toolInput: { query: "x" },
        toolOutputRaw: { raw: true },
        toolOutputSummary: { summary: true },
        status: "ok",
        durationMs: 5,
        sessionCompanyScope: [],
        ts: new Date("2026-03-30T10:20:30.000Z"),
      });

      const tcrc = await insertTcrcEntry(tx, {
        agentSessionId: session.id,
        turnId: turn.id,
        sourceToolCallId: toolCall.id,
        resultType: "sql_result",
        rawPayload: { rows: [{ a: 1 }] },
        summaryPayload: { highlights: ["a=1"] },
        shapeMetadata: { rowCount: 1 },
      });

      await upsertReferral(tx, {
        agentSessionId: session.id,
        turnId: turn.id,
        referenceText: "former result",
        resolvedType: "tool_result",
        resolvedId: tcrc.resultId,
        confidence: 0.9,
      });

      await upsertReferral(tx, {
        agentSessionId: session.id,
        referenceText: "former result",
        resolvedType: "tool_result",
        resolvedId: tcrc.resultId,
        confidence: 0.95,
      });

      const summaryRow = await upsertSessionSummary(tx, {
        agentSessionId: session.id,
        turnIndexStart: 0,
        turnIndexEnd: 0,
        summaryText: "User said hello.",
        summaryJson: { topics: ["greeting"] },
      });

      await insertSemanticFacts(tx, [
        {
          agentSessionId: session.id,
          factText: "User greeted",
          confidence: 0.8,
          sourceSummaryId: summaryRow.id,
        },
      ]);

      return { session, turn, tcrc };
    });

    const loaded = await getTcrcEntryById(client, out.tcrc.resultId);
    const turns = await loadRecentTurnSummaries(client, session.id, 15);
    const sessionSum = await loadSessionSummary(client, session.id);

    const count = await client.query<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM agent_turns WHERE agent_session_id = $1::uuid`,
      [session.id],
    );

    return {
      skipped: false as const,
      loaded,
      turns,
      sessionSum,
      turnCount: count.rows[0]?.n ?? 0,
      tcrcId: out.tcrc.resultId,
    };
  });

  if (result === null) {
    assert.ok(true);
    return;
  }
  if (result.skipped) {
    assert.ok(true);
    return;
  }

  assert.equal(result.turnCount, 1);
  assert.ok(result.loaded);
  assert.equal(result.loaded?.id, result.tcrcId);
  assert.equal(result.turns.length, 1);
  assert.equal(result.turns[0]?.user_summary, "Hello");
  assert.ok(result.sessionSum);
  assert.match(result.sessionSum?.summary_text ?? "", /hello/i);
});
