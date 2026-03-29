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
  created_at: Date;
  updated_at: Date;
};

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
    SET status = 'processing', stage = 'load', updated_at = now()
    WHERE id = $1 AND status = 'queued'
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
    ORDER BY created_at ASC
    LIMIT 1
    `,
  );
  return r.rows[0]?.id ?? null;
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
        updated_at = now()
    WHERE id = $1
    `,
    [jobId, rowsProcessed, JSON.stringify(warnings)],
  );
}

export async function markJobFailed(
  client: PoolClient,
  jobId: string,
  errors: unknown[],
) {
  await client.query(
    `
    UPDATE ingest_jobs
    SET status = 'failed',
        stage = null,
        errors = $2::jsonb,
        updated_at = now()
    WHERE id = $1
    `,
    [jobId, JSON.stringify(errors)],
  );
}

/**
 * Pause job for HITL: unknown CSV profile or mapping that needs human approval.
 * Caller must be in `processing` (e.g. right after `tryClaimJob`).
 */
export async function markJobAwaitingReview(
  client: PoolClient,
  jobId: string,
  tableMetadata: Record<string, unknown>,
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

  const blocking = ["unknown_csv_profile_or_mapping"];
  await client.query(
    `
    INSERT INTO ingest_review_tasks (job_id, status, blocking_reasons)
    VALUES ($1, 'open', $2::jsonb)
    ON CONFLICT (job_id) DO UPDATE SET
      status = 'open',
      blocking_reasons = EXCLUDED.blocking_reasons,
      resolved_at = NULL
    `,
    [jobId, JSON.stringify(blocking)],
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
  return r.rows.length > 0;
}

export function jobToStatusPayload(
  job: IngestJobRecord,
): IngestJobStatus {
  return {
    job_id: job.id,
    status: job.status as IngestJobStatus["status"],
    stage: (job.stage as IngestJobStatus["stage"]) ?? null,
    rows_total: job.rows_total ?? undefined,
    rows_processed: job.rows_processed ?? undefined,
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
