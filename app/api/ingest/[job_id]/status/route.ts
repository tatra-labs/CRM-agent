import { NextResponse } from "next/server";
import { z } from "zod";

import { resolveAuth } from "@/lib/server/auth";
import { jsonError } from "@/lib/server/errors";
import { getPool } from "@/lib/server/db";
import { getIngestJob, jobToStatusPayload } from "@/lib/server/ingest-repository";

import type { IngestJobStatus } from "@/lib/types/api";

export const runtime = "nodejs";

const uuidParam = z.string().uuid();

type RouteContext = { params: Promise<{ job_id: string }> };

export async function GET(
  _request: Request,
  context: RouteContext,
): Promise<NextResponse<IngestJobStatus | { error: unknown }>> {
  const auth = await resolveAuth(_request);
  if (!auth.ok) {
    return jsonError(auth.status, "UNAUTHORIZED", auth.message);
  }

  const { job_id: rawId } = await context.params;
  const idParse = uuidParam.safeParse(rawId);
  if (!idParse.success) {
    return jsonError(400, "VALIDATION", "Invalid job_id");
  }
  const jobId = idParse.data;

  const pool = getPool();
  if (!pool) {
    return jsonError(503, "SERVICE_UNAVAILABLE", "Database not configured");
  }

  const client = await pool.connect();
  try {
    const job = await getIngestJob(client, jobId);
    if (!job) {
      return jsonError(404, "NOT_FOUND", "Ingest job not found");
    }
    const body = jobToStatusPayload(job);
    return NextResponse.json(body);
  } finally {
    client.release();
  }
}
