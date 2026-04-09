import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

import { summarizeTabularResult } from "@/lib/server/agent-part2/summarize-tool-result";
import { TcrcServicePart2 } from "@/lib/server/agent-part2/tcrc-service";
import type { CompanyId } from "@/lib/types/api";

function makeSummary(intent: string, n: number) {
  return summarizeTabularResult({
    intent,
    rows: Array.from({ length: n }, (_, i) => ({ i })),
    rowCount: n,
    elapsedMs: 1,
  });
}

test("TcrcServicePart2 union produces third id and records lineage", () => {
  const sid = randomUUID();
  const turn = randomUUID();
  const scope: CompanyId[] = [randomUUID()];
  const tcrc = new TcrcServicePart2();

  const a = tcrc.add({
    session_id: sid,
    turn_id: turn,
    scope_company_ids: scope,
    raw_result: { rows: [{ x: 1 }, { x: 2 }] },
    summary: makeSummary("A", 2),
  });
  const b = tcrc.add({
    session_id: sid,
    turn_id: turn,
    scope_company_ids: scope,
    raw_result: { rows: [{ x: 3 }] },
    summary: makeSummary("B", 1),
  });

  const out = tcrc.applyManagementFromSpec({
    sessionId: sid,
    turnId: turn,
    scopeCompanyIds: scope,
    plan: {
      op: "union",
      input_result_ids: [a, b],
      spec: {},
    },
  });

  assert.equal(out.ok, true);
  assert.ok(out.outputResultId);
  const merged = tcrc.get(out.outputResultId!);
  assert.ok(merged && typeof merged === "object");
  const raw = (merged as { raw?: { row_count?: number } }).raw;
  assert.equal(raw?.row_count, 3);

  const ops = tcrc.listOps(sid);
  assert.equal(ops.length, 1);
  assert.equal(ops[0].op, "union");
  assert.deepEqual(new Set(ops[0].inputResultIds), new Set([a, b]));
});

test("TcrcServicePart2 rejects union when scopes differ", () => {
  const sid = randomUUID();
  const turn = randomUUID();
  const tcrc = new TcrcServicePart2();
  const a = tcrc.add({
    session_id: sid,
    turn_id: turn,
    scope_company_ids: [randomUUID()],
    raw_result: { rows: [] },
    summary: makeSummary("A", 0),
  });
  const b = tcrc.add({
    session_id: sid,
    turn_id: turn,
    scope_company_ids: [randomUUID()],
    raw_result: { rows: [] },
    summary: makeSummary("B", 0),
  });

  const out = tcrc.applyManagementFromSpec({
    sessionId: sid,
    turnId: turn,
    scopeCompanyIds: [randomUUID()],
    plan: {
      op: "union",
      input_result_ids: [a, b],
      spec: {},
    },
  });
  assert.equal(out.ok, false);
  assert.ok(String(out.error).includes("scope"));
});
