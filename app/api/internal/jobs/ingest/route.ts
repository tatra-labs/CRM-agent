import { NextResponse } from "next/server";
import { z } from "zod";

import { jsonError } from "@/lib/server/errors";
import { getPool } from "@/lib/server/db";
import {
  getOptionalRedis,
  releaseGlobalIngestWorkerLock,
  tryAcquireGlobalIngestWorkerLock,
} from "@/lib/server/ingest-redis";
import { verifyInternalSecret } from "@/lib/server/internal-auth";
import {
  processIngestJob,
  processNextQueuedJob,
} from "@/lib/server/ingest-worker";

export const runtime = "nodejs";
export const maxDuration = 60;

async function handleIngestWorker(request: Request) {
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
  const jobParam = url.searchParams.get("job_id");
  const jobIdParse = jobParam ? z.string().uuid().safeParse(jobParam) : null;
  if (jobParam && !jobIdParse?.success) {
    return jsonError(400, "VALIDATION", "Invalid job_id query parameter");
  }

  const client = await pool.connect();
  const redis = getOptionalRedis();
  let globalLock = false;
  try {
    if (jobIdParse?.success) {
      const result = await processIngestJob(client, jobIdParse.data);
      return NextResponse.json({
        processed: result.ok && !result.skipped && !result.awaiting_review,
        skipped: result.skipped ?? false,
        awaiting_review: result.awaiting_review ?? false,
        job_id: jobIdParse.data,
        error: result.error,
      });
    }

    if (redis) {
      globalLock = await tryAcquireGlobalIngestWorkerLock(redis, 55);
      if (!globalLock) {
        return NextResponse.json({
          processed: false,
          skipped: true,
          reason: "global_worker_lock_held",
        });
      }
    }

    const next = await processNextQueuedJob(client);
    return NextResponse.json({
      processed: next.processed,
      awaiting_review: next.awaiting_review ?? false,
      job_id: next.jobId,
    });
  } finally {
    if (globalLock && redis) {
      await releaseGlobalIngestWorkerLock(redis).catch(() => {});
    }
    client.release();
  }
}

/** Manual trigger (e.g. CI) or tools that send `Authorization: Bearer`. */
export async function POST(request: Request) {
  return handleIngestWorker(request);
}

/** Vercel Cron invokes the path with GET (`doc/backend-design.md` §6). */
export async function GET(request: Request) {
  return handleIngestWorker(request);
}
