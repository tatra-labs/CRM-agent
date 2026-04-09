import assert from "node:assert/strict";
import test from "node:test";

import { extractFirstJsonObject } from "@/lib/server/agent-part2/parse-model-json";
import { buildScopedSqlQuery } from "@/lib/server/agent-part2/sql-scope";
import { summarizeTabularResult } from "@/lib/server/agent-part2/summarize-tool-result";

test("extractFirstJsonObject parses fenced JSON", () => {
  const text = 'Here:\n```json\n{"a":1}\n```';
  const v = extractFirstJsonObject(text) as { a: number };
  assert.equal(v.a, 1);
});

test("buildScopedSqlQuery uses company_id for accounts", () => {
  const { text } = buildScopedSqlQuery(
    "SELECT company_id, count(*) AS n FROM accounts GROUP BY company_id",
  );
  assert.match(text, /company_id = ANY\(\$1::uuid\[\]\)/);
});

test("buildScopedSqlQuery uses id for companies-only", () => {
  const { text } = buildScopedSqlQuery("SELECT id, name FROM companies");
  assert.match(text, /_agent_scope\.id = ANY\(\$1::uuid\[\]\)/);
});

test("summarizeTabularResult builds tool_call_summary shape", () => {
  const s = summarizeTabularResult({
    intent: "Count accounts",
    rows: [{ company_id: "x", n: "2" }],
    rowCount: 1,
    elapsedMs: 5,
  });
  assert.equal(s.intent, "Count accounts");
  assert.equal(s.stats.row_count, 1);
  assert.ok(s.highlights.length >= 1);
});
