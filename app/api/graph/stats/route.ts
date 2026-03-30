import { NextResponse } from "next/server";
import neo4j from "neo4j-driver";

import { resolveAuth } from "@/lib/server/auth";
import { jsonError } from "@/lib/server/errors";
import { ensureCrmSchema } from "@/lib/server/neo4j-crm";
import { getNeo4jDatabaseName, getOptionalNeo4jDriver } from "@/lib/server/neo4j";

import type { GraphStatsResponse } from "@/lib/types/api";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const auth = await resolveAuth(request);
  if (!auth.ok) {
    return jsonError(auth.status, "UNAUTHORIZED", auth.message);
  }

  const driver = getOptionalNeo4jDriver();
  if (!driver) {
    const body: GraphStatsResponse = {};
    return NextResponse.json(body);
  }

  try {
    await ensureCrmSchema(driver);
  } catch {
    /* non-fatal: stats still work without DDL */
  }

  const db = getNeo4jDatabaseName();
  const session = driver.session({ database: db });
  try {
    const result = await session.executeRead((tx) =>
      tx.run(`
        MATCH (n)
        WHERE n:Company OR n:Account OR n:AccountName
        WITH head(labels(n)) AS label, count(*) AS c
        WHERE label IS NOT NULL
        RETURN label, c
      `),
    );

    const body: GraphStatsResponse = {};
    for (const rec of result.records) {
      const label = rec.get("label");
      const c = rec.get("c");
      if (typeof label !== "string") continue;
      const n = neo4j.isInt(c) ? c.toNumber() : Number(c);
      if (!Number.isNaN(n)) body[label] = n;
    }
    return NextResponse.json(body);
  } catch {
    const body: GraphStatsResponse = {};
    return NextResponse.json(body);
  } finally {
    await session.close();
  }
}
