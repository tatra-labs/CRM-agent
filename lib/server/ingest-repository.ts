import type { PoolClient } from "pg";

import type { IngestJobStatus } from "@/lib/types/api";

export type IngestJobRecord = {
  id: string;
  company_id: string;
  status: string;
  stage: string | null;
  filename: string | null;
  storage_path: string | null;
  rows_total: number | null;
  rows_processed: number | null;
  errors: unknown[];
  warnings: unknown[];
  table_metadata: Record<string, unknown> | null;
  field_status: Record<string, unknown> | null;
  mapping: Record<string, unknown> | null;
  human_review_required: boolean;
  attempt_count: number;
  next_retry_at: Date | null;
  last_error_code: string | null;
  created_at: Date;
  updated_at: Date;
};

const STAGE_START: Record<string, number> = {
  analyze: 0.05,
  map: 0.2,
  load: 0.35,
  load_relational: 0.35,
  project_graph: 0.8,
};

const STAGE_END: Record<string, number> = {
  analyze: 0.2,
  map: 0.35,
  load: 0.8,
  load_relational: 0.8,
  project_graph: 1,
};

function clampProgress(value: number): number {
  if (Number.isNaN(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return Number(value.toFixed(4));
}

function computeStageProgress(job: IngestJobRecord): number | undefined {
  if (job.status === "queued") return 0;
  if (job.status === "complete") return 1;
  if (job.status === "failed") return undefined;
  if (job.status === "awaiting_review") return 1;

  const stage = job.stage ?? "";
  if (stage === "load" || stage === "load_relational") {
    const total = job.rows_total ?? 0;
    const processed = job.rows_processed ?? 0;
    if (total > 0) {
      return clampProgress(processed / total);
    }
  }
  return 0;
}

function computeOverallProgress(job: IngestJobRecord): number {
  if (job.status === "queued") return 0;
  if (job.status === "complete") return 1;

  const stage = job.stage ?? "";
  const start = STAGE_START[stage];
  const end = STAGE_END[stage];
  const stageProgress = computeStageProgress(job) ?? 0;

  if (typeof start === "number" && typeof end === "number") {
    const span = Math.max(0, end - start);
    return clampProgress(start + span * stageProgress);
  }

  if (job.status === "awaiting_review") {
    // Mapping is complete; waiting on human decision.
    return 0.35;
  }
  if (job.status === "failed") {
    // Preserve latest meaningful progress approximation.
    return clampProgress(job.rows_total && job.rows_total > 0
      ? (job.rows_processed ?? 0) / job.rows_total
      : 0);
  }
  return 0;
}

export async function insertIngestJob(
  client: PoolClient,
  params: {
    companyId: string;
    filename: string;
    storagePath: string | null;
  },
): Promise<{ id: string }> {
  const r = await client.query<{ id: string }>(
    `
    INSERT INTO ingest_jobs (company_id, status, filename, storage_path)
    VALUES ($1, 'queued', $2, $3)
    RETURNING id
    `,
    [params.companyId, params.filename, params.storagePath],
  );
  return { id: r.rows[0]!.id };
}

export async function getIngestJob(
  client: PoolClient,
  jobId: string,
): Promise<IngestJobRecord | null> {
  const r = await client.query<IngestJobRecord>(
    `SELECT * FROM ingest_jobs WHERE id = $1`,
    [jobId],
  );
  return r.rows[0] ?? null;
}

export async function listIngestJobs(
  client: PoolClient,
  limit: number,
): Promise<
  {
    job_id: string;
    filename: string | undefined;
    status: string;
    rows_loaded: number | undefined;
    created_at: string;
  }[]
> {
  const r = await client.query<{
    id: string;
    filename: string | null;
    status: string;
    rows_processed: number | null;
    created_at: Date;
  }>(
    `
    SELECT id, filename, status, rows_processed, created_at
    FROM ingest_jobs
    ORDER BY created_at DESC
    LIMIT $1
    `,
    [limit],
  );

  return r.rows.map((row) => ({
    job_id: row.id,
    filename: row.filename ?? undefined,
    status: row.status,
    rows_loaded: row.rows_processed ?? undefined,
    created_at:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : String(row.created_at),
  }));
}

export async function listStaleIngestFiles(
  client: PoolClient,
  olderThanHours: number,
  limit: number,
): Promise<Array<{ id: string; storage_path: string }>> {
  const r = await client.query<{ id: string; storage_path: string }>(
    `
    SELECT id, storage_path
    FROM ingest_jobs
    WHERE storage_path IS NOT NULL
      AND status IN ('complete', 'failed')
      AND updated_at < now() - ($1::text || ' hours')::interval
    ORDER BY updated_at ASC
    LIMIT $2
    `,
    [String(olderThanHours), limit],
  );

  return r.rows.filter((row) => Boolean(row.storage_path));
}

/** Return job to queue when Redis per-job lease could not be acquired (`plan/backend_plan.md` §10). */
export async function revertJobToQueued(
  client: PoolClient,
  jobId: string,
): Promise<boolean> {
  const r = await client.query(
    `
    UPDATE ingest_jobs
    SET status = 'queued', stage = null, updated_at = now()
    WHERE id = $1 AND status = 'processing'
    RETURNING id
    `,
    [jobId],
  );
  return r.rows.length > 0;
}

/** Returns the job row when status was `queued` and is now `processing`. */
export async function tryClaimJob(
  client: PoolClient,
  jobId: string,
): Promise<IngestJobRecord | null> {
  const r = await client.query<IngestJobRecord>(
    `
    UPDATE ingest_jobs
    SET status = 'processing',
        stage = 'analyze',
        attempt_count = COALESCE(attempt_count, 0) + 1,
        updated_at = now()
    WHERE id = $1
      AND status = 'queued'
      AND (next_retry_at IS NULL OR next_retry_at <= now())
    RETURNING *
    `,
    [jobId],
  );
  return r.rows[0] ?? null;
}

export async function findNextQueuedJobId(
  client: PoolClient,
): Promise<string | null> {
  const r = await client.query<{ id: string }>(
    `
    SELECT id FROM ingest_jobs
    WHERE status = 'queued'
      AND (next_retry_at IS NULL OR next_retry_at <= now())
    ORDER BY created_at ASC
    LIMIT 1
    `,
  );
  return r.rows[0]?.id ?? null;
}

export async function setJobStage(
  client: PoolClient,
  jobId: string,
  stage: "analyze" | "map" | "load" | "load_relational" | "project_graph",
): Promise<void> {
  await client.query(
    `
    UPDATE ingest_jobs
    SET stage = $2,
        updated_at = now()
    WHERE id = $1
    `,
    [jobId, stage],
  );
}

export async function updateJobRowProgress(
  client: PoolClient,
  jobId: string,
  rowsProcessed: number,
  rowsTotal?: number,
): Promise<void> {
  await client.query(
    `
    UPDATE ingest_jobs
    SET rows_processed = $2,
        rows_total = COALESCE($3, rows_total),
        updated_at = now()
    WHERE id = $1
    `,
    [jobId, rowsProcessed, rowsTotal ?? null],
  );
}

export async function markJobComplete(
  client: PoolClient,
  jobId: string,
  rowsProcessed: number,
  warnings: unknown[],
) {
  await client.query(
    `
    UPDATE ingest_jobs
    SET status = 'complete',
        stage = null,
        rows_processed = $2,
        rows_total = $2,
        warnings = $3::jsonb,
        next_retry_at = NULL,
        last_error_code = NULL,
        updated_at = now()
    WHERE id = $1
    `,
    [jobId, rowsProcessed, JSON.stringify(warnings)],
  );
}

export async function clearIngestStoragePath(
  client: PoolClient,
  jobId: string,
) {
  await client.query(
    `
    UPDATE ingest_jobs
    SET storage_path = NULL,
        updated_at = now(),
        table_metadata = COALESCE(table_metadata, '{}'::jsonb) || '{"storage_deleted":true}'::jsonb
    WHERE id = $1
    `,
    [jobId],
  );
}

export async function markJobFailed(
  client: PoolClient,
  jobId: string,
  errors: unknown[],
  errorCode = "INGEST_FAILED",
) {
  await client.query(
    `
    UPDATE ingest_jobs
    SET status = 'failed',
        stage = null,
        last_error_code = $3,
        errors = $2::jsonb,
        updated_at = now()
    WHERE id = $1
    `,
    [jobId, JSON.stringify(errors), errorCode],
  );
}

export async function scheduleJobRetry(
  client: PoolClient,
  jobId: string,
  errors: unknown[],
  options: {
    errorCode: string;
    attemptCount: number;
    maxAttempts: number;
    baseBackoffSeconds: number;
  },
): Promise<"queued_for_retry" | "failed_permanent"> {
  if (options.attemptCount >= options.maxAttempts) {
    await markJobFailed(client, jobId, errors, options.errorCode);
    return "failed_permanent";
  }

  const retrySeconds = Math.max(
    5,
    options.baseBackoffSeconds * Math.pow(2, Math.max(0, options.attemptCount - 1)),
  );

  await client.query(
    `
    UPDATE ingest_jobs
    SET status = 'queued',
        stage = null,
        errors = $2::jsonb,
        last_error_code = $3,
        next_retry_at = now() + make_interval(secs => $4::int),
        updated_at = now()
    WHERE id = $1
    `,
    [jobId, JSON.stringify(errors), options.errorCode, Math.floor(retrySeconds)],
  );
  return "queued_for_retry";
}

/**
 * Pause job for HITL: unknown CSV profile or mapping that needs human approval.
 * Caller must be in `processing` (e.g. right after `tryClaimJob`).
 */
export async function markJobAwaitingReview(
  client: PoolClient,
  jobId: string,
  tableMetadata: Record<string, unknown>,
  options?: {
    blockingReasons?: string[];
    proposedPatch?: Record<string, unknown>;
  },
): Promise<boolean> {
  const r = await client.query(
    `
    UPDATE ingest_jobs
    SET status = 'awaiting_review',
        stage = 'map',
        table_metadata = $2::jsonb,
        human_review_required = true,
        errors = '[]'::jsonb,
        updated_at = now()
    WHERE id = $1 AND status = 'processing'
    RETURNING id
    `,
    [jobId, JSON.stringify(tableMetadata)],
  );
  if (r.rows.length === 0) return false;

  const blocking =
    options?.blockingReasons && options.blockingReasons.length > 0
      ? options.blockingReasons
      : ["UNSUPPORTED_FILE_SHAPE"];
  await client.query(
    `
    INSERT INTO ingest_review_tasks (job_id, status, blocking_reasons, proposed_patch)
    VALUES ($1, 'open', $2::jsonb, $3::jsonb)
    ON CONFLICT (job_id) DO UPDATE SET
      status = 'open',
      blocking_reasons = EXCLUDED.blocking_reasons,
      proposed_patch = EXCLUDED.proposed_patch,
      resolved_at = NULL
    `,
    [
      jobId,
      JSON.stringify(blocking),
      JSON.stringify(options?.proposedPatch ?? {}),
    ],
  );
  return true;
}

/** Returns true when a row was updated (job was `awaiting_review`). */
export async function applyReviewAndRequeue(
  client: PoolClient,
  jobId: string,
  mapping: Record<string, unknown>,
): Promise<boolean> {
  const r = await client.query(
    `
    UPDATE ingest_jobs
    SET mapping = $2::jsonb,
        status = 'queued',
        human_review_required = false,
        stage = null,
        updated_at = now()
    WHERE id = $1 AND status = 'awaiting_review'
    RETURNING id
    `,
    [jobId, JSON.stringify(mapping)],
  );
  if (r.rows.length === 0) return false;

  await client.query(
    `
    UPDATE ingest_review_tasks
    SET status = 'approved',
        proposed_patch = $2::jsonb,
        resolved_at = now()
    WHERE job_id = $1
    `,
    [jobId, JSON.stringify(mapping)],
  );

  return true;
}

export function jobToStatusPayload(
  job: IngestJobRecord,
): IngestJobStatus {
  const stageProgress = computeStageProgress(job);
  const overallProgress = computeOverallProgress(job);
  const updatedAtIso =
    job.updated_at instanceof Date ? job.updated_at.toISOString() : String(job.updated_at);

  return {
    job_id: job.id,
    status: job.status as IngestJobStatus["status"],
    stage: (job.stage as IngestJobStatus["stage"]) ?? null,
    rows_total: job.rows_total ?? undefined,
    rows_processed: job.rows_processed ?? undefined,
    stage_progress: stageProgress,
    overall_progress: overallProgress,
    stage_started_at: updatedAtIso,
    stage_updated_at: updatedAtIso,
    errors: Array.isArray(job.errors) ? job.errors : [],
    warnings: Array.isArray(job.warnings) ? job.warnings : [],
    table_metadata:
      job.table_metadata && typeof job.table_metadata === "object"
        ? (job.table_metadata as Record<string, unknown>)
        : {},
    field_status:
      job.field_status && typeof job.field_status === "object"
        ? (job.field_status as Record<string, unknown>)
        : {},
  };
}
