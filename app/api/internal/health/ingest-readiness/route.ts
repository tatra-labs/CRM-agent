import { NextResponse } from "next/server";

import { getPool } from "@/lib/server/db";
import { jsonError } from "@/lib/server/errors";
import { checkIngestReadiness } from "@/lib/server/ingest-readiness";
import { verifyInternalSecret } from "@/lib/server/internal-auth";

export const runtime = "nodejs";
export const maxDuration = 30;

/**
 * Internal deployment validation: DB ping, local ingest dir, Neo4j flag, cron secret.
 * Authenticate with `CRON_SECRET` (`x-internal-secret` or `Authorization: Bearer`).
 */
export async function GET(request: Request) {
  if (!process.env.CRON_SECRET?.trim()) {
    return jsonError(503, "CONFIG", "CRON_SECRET is not configured");
  }
  if (!verifyInternalSecret(request)) {
    return jsonError(401, "UNAUTHORIZED", "Invalid internal secret");
  }

  const pool = getPool();
  const result = await checkIngestReadiness({
    pingDatabase: async () => {
      if (!pool) return false;
      try {
        await pool.query("SELECT 1");
        return true;
      } catch {
        return false;
      }
    },
  });

  return NextResponse.json(result);
}
