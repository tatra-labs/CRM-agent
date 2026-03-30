import { NextResponse } from "next/server";
import { z } from "zod";

import { getPool } from "@/lib/server/db";
import { jsonError } from "@/lib/server/errors";
import {
  getIngestJob,
  getIngestOperationalMetrics,
  jobToStatusPayload,
} from "@/lib/server/ingest-repository";
import { verifyInternalSecret } from "@/lib/server/internal-auth";

export const runtime = "nodejs";
export const maxDuration = 30;

const windowSchema = z.coerce.number().int().min(1).max(168);

export async function GET(request: Request) {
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
  const windowParam = url.searchParams.get("window_hours");
  const windowHours =
    windowParam === null || windowParam === ""
      ? ({ success: true as const, data: undefined } as const)
      : windowSchema.safeParse(windowParam);
  if (!windowHours.success) {
    return jsonError(400, "VALIDATION", "Invalid window_hours (1–168)");
  }
  const jobIdParam = url.searchParams.get("job_id");
  const jobIdParsed =
    jobIdParam === null || jobIdParam === ""
      ? ({ success: true as const, data: undefined as string | undefined })
      : z.string().uuid().safeParse(jobIdParam);
  if (!jobIdParsed.success) {
    return jsonError(400, "VALIDATION", "Invalid job_id");
  }

  const client = await pool.connect();
  try {
    if (jobIdParsed.data) {
      const job = await getIngestJob(client, jobIdParsed.data);
      if (!job) {
        return jsonError(404, "NOT_FOUND", "Ingest job not found");
      }
      return NextResponse.json({
        kind: "job",
        job: jobToStatusPayload(job),
      });
    }

    const metrics = await getIngestOperationalMetrics(
      client,
      windowHours.data ?? 24,
    );
    return NextResponse.json({ kind: "aggregate", ...metrics });
  } finally {
    client.release();
  }
}
