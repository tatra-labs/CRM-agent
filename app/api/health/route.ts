import { NextResponse } from "next/server";

import {
  getIngestCsvParserMode,
  isAnthropicApiKeyConfigured,
  isIngestAnalyzerEnabled,
  isIngestStrictReviewEnabled,
  isLangfuseConfigured,
  isNeo4jConfigured,
  isUpstashRedisConfigured,
  getOptionalDatabaseUrl,
} from "@/lib/env";
import { getPool } from "@/lib/server/db";

import type { HealthResponse } from "@/lib/types/api";

import packageJson from "../../../package.json";

export const runtime = "nodejs";

export async function GET(
  request: Request,
): Promise<NextResponse<HealthResponse>> {
  let database = false;
  const dbUrl = getOptionalDatabaseUrl();
  if (dbUrl) {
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

  const reqUrl = new URL(request.url);
  const includeIngest = reqUrl.searchParams.get("include") === "ingest";

  const body: HealthResponse = {
    ok: true,
    version: packageJson.version,
    database,
    anthropic_configured: isAnthropicApiKeyConfigured(),
    neo4j_configured: isNeo4jConfigured(),
    redis_configured: isUpstashRedisConfigured(),
    langfuse_configured: isLangfuseConfigured(),
    ...(includeIngest
      ? {
          ingest: {
            analyzer_enabled: isIngestAnalyzerEnabled(),
            csv_parser_mode: getIngestCsvParserMode(),
            strict_review: isIngestStrictReviewEnabled(),
          },
        }
      : {}),
  };
  return NextResponse.json(body);
}
