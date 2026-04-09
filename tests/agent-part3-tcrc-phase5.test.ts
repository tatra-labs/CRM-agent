import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

import { withClient } from "@/lib/server/db";
import { insertChatSession } from "@/lib/server/chat-sessions-repository";
import { TcrcServicePart3 } from "@/lib/server/agent-part3/tcrc-service";
import {
  createAgentSession,
  withTransaction,
} from "@/lib/server/agent-part3/repositories/agent-repository";
import type { CompanyId } from "@/lib/types/api";

test("TcrcServicePart3 union persists third row and tool_result_cache_ops", async (t) => {
  const ran = await withClient(async (client) => {
    const has = await client.query<{ ok: boolean }>(
      `SELECT to_regclass('public.tool_result_cache_ops') IS NOT NULL AS ok`,
    );
    if (!has.rows[0]?.ok) {
      return "skip" as const;
    }

    const chatSessionId = randomUUID();
    const scope: CompanyId[] = [randomUUID()];
    await insertChatSession(client, chatSessionId, scope);

    const session = await createAgentSession(client, {
      sessionId: chatSessionId,
      systemType: "stateful_v2",
      sessionCompanyScope: scope,
      metadata: {},
    });

    await withTransaction(client, async (tx) => {
      const tcrc = new TcrcServicePart3(tx, session.id);

      const id1 = await tcrc.addToolResult({
        resultType: "test",
        raw: { rows: [{ k: 1 }] },
        summary: { intent: "one", stats: { row_count: 1 }, highlights: [], limitations: [] },
        scopeCompanyIds: scope,
      });
      const id2 = await tcrc.addToolResult({
        resultType: "test",
        raw: { rows: [{ k: 2 }] },
        summary: { intent: "two", stats: { row_count: 1 }, highlights: [], limitations: [] },
        scopeCompanyIds: scope,
      });

      const out = await tcrc.applyManagementFromSpec({
        scopeCompanyIds: scope,
        plan: {
          op: "union",
          input_result_ids: [id1, id2],
          spec: {},
        },
      });

      assert.equal(out.ok, true);
      assert.ok(out.outputResultId);

      const ops = await tx.query<{ n: string }>(
        `SELECT COUNT(*)::text AS n FROM tool_result_cache_ops WHERE agent_session_id = $1::uuid`,
        [session.id],
      );
      assert.equal(Number(ops.rows[0]?.n ?? 0), 1);
    });
    return "ok" as const;
  });

  if (ran === null) {
    t.skip("DATABASE_URL not configured");
    return;
  }
  if (ran === "skip") {
    t.skip("tool_result_cache_ops table missing (run migrations)");
  }
});
