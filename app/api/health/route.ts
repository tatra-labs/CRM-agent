import { NextResponse } from "next/server";

import { getOptionalDatabaseUrl } from "@/lib/env";
import { getPool } from "@/lib/server/db";

import type { HealthResponse } from "@/lib/types/api";

import packageJson from "../../../package.json";

export const runtime = "nodejs";

export async function GET(): Promise<NextResponse<HealthResponse>> {
  let database = false;
  const url = getOptionalDatabaseUrl();
  if (url) {
    const pool = getPool();
    if (pool) {
      try {
        await pool.query("SELECT 1");
        database = true;
      } catch {
        database = false;
      }
    }
  }

  const body: HealthResponse = {
    ok: true,
    version: packageJson.version,
    database,
  };
  return NextResponse.json(body);
}
