import { NextResponse } from "next/server";
import { z } from "zod";

import { getPool } from "@/lib/server/db";
import { getIngestFileRetentionHours } from "@/lib/env";
import { jsonError } from "@/lib/server/errors";
import { cleanupStaleIngestFiles } from "@/lib/server/ingest-cleanup";
import { verifyInternalSecret } from "@/lib/server/internal-auth";

export const runtime = "nodejs";
export const maxDuration = 60;

const retentionSchema = z.coerce.number().int().positive();
const limitSchema = z.coerce.number().int().min(1).max(500);

async function handleCleanup(request: Request) {
  if (!process.env.CRON_SECRET?.trim()) {
    return jsonError(503, "CONFIG", "CRON_SECRET is not configured");
  }
  if (!verifyInternalSecret(request)) {
    return jsonError(401, "UNAUTHORIZED", "Invalid internal secret");
  }

  const pool = getPool();
  if (!pool) {
    return jsonError(503, "SERVICE_UNAVAILABLE", "Database not configured");
  }

  const url = new URL(request.url);
  const retentionParam = url.searchParams.get("retention_hours");
  const limitParam = url.searchParams.get("limit");

  const retention = retentionParam
    ? retentionSchema.safeParse(retentionParam)
    : { success: true as const, data: getIngestFileRetentionHours() };
  if (!retention.success) {
    return jsonError(400, "VALIDATION", "Invalid retention_hours");
  }

  const limit = limitParam
    ? limitSchema.safeParse(limitParam)
    : { success: true as const, data: 200 };
  if (!limit.success) {
    return jsonError(400, "VALIDATION", "Invalid limit");
  }

  const client = await pool.connect();
  try {
    const result = await cleanupStaleIngestFiles(client, {
      retentionHours: retention.data,
      limit: limit.data,
    });
    return NextResponse.json(result);
  } finally {
    client.release();
  }
}

export async function GET(request: Request) {
  return handleCleanup(request);
}

export async function POST(request: Request) {
  return handleCleanup(request);
}

