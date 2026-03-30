import assert from "node:assert/strict";
import test from "node:test";

import { getPool } from "@/lib/server/db";
import { buildScopedSqlQuery } from "@/lib/server/agent-part2/sql-scope";
import { createPart2ToolAdapters } from "@/lib/server/agent-part2/tool-adapters";
import { InMemoryTcrcServicePart2 } from "@/lib/server/agent-part2/tcrc-service";

/**
 * Scope regression: session scope [A] must not return rows whose company_id is B.
 * Skips when DB or data is unavailable.
 */
test("SQL executor scoped to first company excludes other companies' rows", async (t) => {
  const pool = getPool();
  if (!pool) {
    t.skip("DATABASE_URL not configured");
    return;
  }

  const client = await pool.connect();
  let companyA: string;
  let companyB: string;
  try {
    const r = await client.query(
      `SELECT id FROM companies ORDER BY created_at ASC LIMIT 2`,
    );
    if (r.rows.length < 2) {
      t.skip("Need at least two companies in DB for scope regression");
      return;
    }
    companyA = String(r.rows[0].id);
    companyB = String(r.rows[1].id);

    const countB = await client.query(
      `SELECT count(*)::int AS n FROM accounts WHERE company_id = $1::uuid`,
      [companyB],
    );
    const nB = Number(countB.rows[0]?.n ?? 0);
    if (nB === 0) {
      t.skip("No accounts for second company — cannot validate exclusion");
      return;
    }
  } finally {
    client.release();
  }

  const inner = `SELECT company_id, id FROM accounts`;
  const { text } = buildScopedSqlQuery(inner);
  const tcrc = new InMemoryTcrcServicePart2();
  const adapters = createPart2ToolAdapters({ pool, tcrc });

  const exec = await adapters.executeSqlReadOnly({
    query: inner,
    timeoutMs: 30_000,
    rowLimit: 500,
    sessionCompanyScope: [companyA],
  });

  if ("code" in exec) {
    throw new Error(exec.message);
  }

  for (const row of exec.rows) {
    assert.equal(String(row.company_id), companyA);
  }

  const hasB = exec.rows.some((row) => String(row.company_id) === companyB);
  assert.equal(hasB, false);
});
