import { NextResponse } from "next/server";
import { z } from "zod";

import { resolveAuth } from "@/lib/server/auth";
import { jsonError } from "@/lib/server/errors";
import { getPool } from "@/lib/server/db";
import {
  applyReviewAndRequeue,
  getIngestJob,
} from "@/lib/server/ingest-repository";
import { processIngestJob } from "@/lib/server/ingest-worker";

export const runtime = "nodejs";
export const maxDuration = 60;

const uuidParam = z.string().uuid();

const reviewBodySchema = z.object({
  mapping: z.record(z.unknown()),
});

type RouteContext = { params: Promise<{ job_id: string }> };

export async function PATCH(
  request: Request,
  context: RouteContext,
): Promise<NextResponse<{ ok: boolean; job_id: string } | { error: unknown }>> {
  const auth = await resolveAuth(request);
  if (!auth.ok) {
    return jsonError(auth.status, "UNAUTHORIZED", auth.message);
  }

  const { job_id: rawId } = await context.params;
  const idParse = uuidParam.safeParse(rawId);
  if (!idParse.success) {
    return jsonError(400, "VALIDATION", "Invalid job_id");
  }
  const jobId = idParse.data;

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return jsonError(400, "VALIDATION", "Expected JSON body");
  }

  const parsed = reviewBodySchema.safeParse(json);
  if (!parsed.success) {
    return jsonError(422, "UNPROCESSABLE", "Body must include `mapping` object");
  }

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
    if (job.status !== "awaiting_review") {
      return jsonError(
        409,
        "CONFLICT",
        "Job is not awaiting review; cannot apply mapping",
      );
    }

    const updated = await applyReviewAndRequeue(
      client,
      jobId,
      parsed.data.mapping as Record<string, unknown>,
    );
    if (!updated) {
      return jsonError(409, "CONFLICT", "Job review state changed; retry");
    }

    const worker = await processIngestJob(client, jobId);
    if (worker.awaiting_review) {
      return NextResponse.json({
        ok: true,
        job_id: jobId,
        status: "awaiting_review" as const,
      });
    }
    if (!worker.ok && !worker.skipped) {
      return jsonError(
        502,
        "INGEST_FAILED",
        worker.error ?? "Ingest worker failed after review",
      );
    }

    return NextResponse.json({ ok: true, job_id: jobId });
  } finally {
    client.release();
  }
}
