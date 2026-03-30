import type { PoolClient } from "pg";

import type { IngestJobStatus } from "@/lib/types/api";
import { sanitizeTelemetryForStatus } from "@/lib/server/ingest-telemetry";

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
    contentSha256: string;
    canonicalFingerprint: string | null;
  },
): Promise<{ id: string }> {
  const r = await client.query<{ id: string }>(
    `
    INSERT INTO ingest_jobs (
      company_id, status, filename, storage_path, content_sha256, canonical_fingerprint
    )
    VALUES ($1, 'queued', $2, $3, $4, $5)
    RETURNING id
    `,
    [
      params.companyId,
      params.filename,
      params.storagePath,
      params.contentSha256,
      params.canonicalFingerprint,
    ],
  );
  return { id: r.rows[0]!.id };
}

/**
 * Same company already ingested this file (byte hash) or the same multiset of Tatra rows
 * (canonical fingerprint, Company A/B preset). Any status except `failed`. Caller skips storage + worker.
 */
export async function findDuplicateIngestJob(
  client: PoolClient,
  companyId: string,
  contentSha256: string,
  canonicalFingerprint: string | null,
): Promise<{ id: string; status: string } | null> {
  const r = await client.query<{ id: string; status: string }>(
    `
    SELECT id, status FROM ingest_jobs
    WHERE company_id = $1
      AND status <> 'failed'
      AND (
        content_sha256 = $2
        OR (
          $3::text IS NOT NULL
          AND canonical_fingerprint IS NOT NULL
          AND canonical_fingerprint = $3
        )
      )
    ORDER BY created_at ASC
    LIMIT 1
    `,
    [companyId, contentSha256, canonicalFingerprint],
  );
  return r.rows[0] ?? null;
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

/** Deep-merge into `table_metadata.telemetry` (jsonb) for observability (Phase 6). */
export async function patchIngestTelemetry(
  client: PoolClient,
  jobId: string,
  patch: Record<string, unknown>,
): Promise<void> {
  await client.query(
    `
    UPDATE ingest_jobs
    SET table_metadata = jsonb_set(
      COALESCE(table_metadata, '{}'::jsonb),
      '{telemetry}',
      COALESCE(table_metadata->'telemetry', '{}'::jsonb) || $2::jsonb,
      true
    ),
    updated_at = now()
    WHERE id = $1
    `,
    [jobId, JSON.stringify(patch)],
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

export type IngestOperationalMetrics = {
  window_hours: number;
  jobs_created_in_window: number;
  counts_by_status: Record<string, number>;
  complete_with_duration_sample: number;
  duration_ms: {
    avg: number | null;
    p50: number | null;
    p95: number | null;
  };
  failure_rate: number | null;
  /** Share of jobs created in the window whose current status is `awaiting_review`. */
  review_required_rate: number | null;
  awaiting_review_now: number;
};

/** Aggregates for internal ops dashboard (Phase 6). */
export async function getIngestOperationalMetrics(
  client: PoolClient,
  windowHours: number,
): Promise<IngestOperationalMetrics> {
  const safeHours = Math.min(168, Math.max(1, Math.floor(windowHours)));
  const wh = String(safeHours);

  const statusRows = await client.query<{ status: string; n: string }>(
    `
    SELECT status, COUNT(*)::text AS n
    FROM ingest_jobs
    WHERE created_at >= now() - ($1::text || ' hours')::interval
    GROUP BY status
    `,
    [wh],
  );

  const counts_by_status: Record<string, number> = {};
  let jobs_created_in_window = 0;
  for (const row of statusRows.rows) {
    const n = Number(row.n);
    counts_by_status[row.status] = n;
    jobs_created_in_window += n;
  }

  const dur = await client.query<{ avg: string | null; p50: string | null; p95: string | null; n: string }>(
    `
    SELECT
      AVG((table_metadata->'telemetry'->>'total_ms')::double precision)::text AS avg,
      percentile_cont(0.5) WITHIN GROUP (ORDER BY (table_metadata->'telemetry'->>'total_ms')::double precision)::text AS p50,
      percentile_cont(0.95) WITHIN GROUP (ORDER BY (table_metadata->'telemetry'->>'total_ms')::double precision)::text AS p95,
      COUNT(*)::text AS n
    FROM ingest_jobs
    WHERE status = 'complete'
      AND created_at >= now() - ($1::text || ' hours')::interval
      AND (table_metadata->'telemetry'->>'total_ms') IS NOT NULL
      AND (table_metadata->'telemetry'->>'total_ms') ~ '^[0-9]+(\\.[0-9]+)?$'
    `,
    [wh],
  );

  const d0 = dur.rows[0];
  const complete_with_duration_sample = d0 ? Number(d0.n) : 0;

  const failComplete = await client.query<{ failed: string; complete: string }>(
    `
    SELECT
      COUNT(*) FILTER (WHERE status = 'failed')::text AS failed,
      COUNT(*) FILTER (WHERE status = 'complete')::text AS complete
    FROM ingest_jobs
    WHERE created_at >= now() - ($1::text || ' hours')::interval
      AND status IN ('failed', 'complete')
    `,
    [wh],
  );
  const fc = failComplete.rows[0];
  const failed = fc ? Number(fc.failed) : 0;
  const complete = fc ? Number(fc.complete) : 0;
  const denom = failed + complete;
  const failure_rate =
    denom > 0 ? Number((failed / denom).toFixed(4)) : null;

  const ar = await client.query<{ n: string }>(
    `SELECT COUNT(*)::text AS n FROM ingest_jobs WHERE status = 'awaiting_review'`,
  );

  const reviewRateRow = await client.query<{ r: string | null }>(
    `
    SELECT
      (COUNT(*) FILTER (WHERE status = 'awaiting_review')::float
        / NULLIF(COUNT(*)::float, 0))::text AS r
    FROM ingest_jobs
    WHERE created_at >= now() - ($1::text || ' hours')::interval
    `,
    [wh],
  );

  const rr = reviewRateRow.rows[0]?.r;

  return {
    window_hours: safeHours,
    jobs_created_in_window,
    counts_by_status,
    complete_with_duration_sample,
    duration_ms: {
      avg: d0?.avg != null ? Number(d0.avg) : null,
      p50: d0?.p50 != null ? Number(d0.p50) : null,
      p95: d0?.p95 != null ? Number(d0.p95) : null,
    },
    failure_rate,
    review_required_rate: rr != null && rr !== "" ? Number(rr) : null,
    awaiting_review_now: ar.rows[0] ? Number(ar.rows[0].n) : 0,
  };
}

export function jobToStatusPayload(
  job: IngestJobRecord,
): IngestJobStatus {
  const stageProgress = computeStageProgress(job);
  const overallProgress = computeOverallProgress(job);
  const updatedAtIso =
    job.updated_at instanceof Date ? job.updated_at.toISOString() : String(job.updated_at);

  const tm =
    job.table_metadata && typeof job.table_metadata === "object"
      ? (job.table_metadata as Record<string, unknown>)
      : {};
  const rawTel = tm.telemetry;
  const observability = sanitizeTelemetryForStatus(
    typeof rawTel === "object" && rawTel !== null
      ? (rawTel as Record<string, unknown>)
      : undefined,
  );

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
    table_metadata: tm,
    field_status:
      job.field_status && typeof job.field_status === "object"
        ? (job.field_status as Record<string, unknown>)
        : {},
    ...(observability && Object.keys(observability).length > 0
      ? { observability }
      : {}),
  };
}
