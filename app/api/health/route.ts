import { NextResponse } from "next/server";

import {
  isAnthropicApiKeyConfigured,
  isLangfuseConfigured,
  isNeo4jConfigured,
  isUpstashRedisConfigured,
  getOptionalDatabaseUrl,
} from "@/lib/env";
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
    anthropic_configured: isAnthropicApiKeyConfigured(),
    neo4j_configured: isNeo4jConfigured(),
    redis_configured: isUpstashRedisConfigured(),
    langfuse_configured: isLangfuseConfigured(),
  };
  return NextResponse.json(body);
}
