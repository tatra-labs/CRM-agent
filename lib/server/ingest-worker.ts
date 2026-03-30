import { randomUUID } from "node:crypto";

import type { PoolClient } from "pg";

import {
  detectProfile,
  mapPresetProfileToRows,
  mapRowsFromColumnMap,
  parseApprovedIngestMapping,
  type MappedAccountRow,
  parseCsvContent,
  type CsvProfile,
} from "@/lib/server/ingest-csv";
import { analyzeIngestSchema } from "@/lib/server/ingest-analyzer";
import {
  isIngestAnalyzerEnabled,
  getIngestMappingConfidenceThreshold,
  getIngestWorkerBaseBackoffSeconds,
  getIngestWorkerMaxAttempts,
} from "@/lib/env";
import {
  replaceIngestMetadataFromAnalysis,
  replaceIngestMetadataFromColumnMap,
  replaceStubIngestMetadata,
} from "@/lib/server/ingest-mapping-repository";
import {
  deleteIngestFile,
  readIngestFileText,
  shouldDeleteIngestFileOnComplete,
} from "@/lib/server/ingest-storage";
import {
  getOptionalRedis,
  releaseIngestJobLease,
  tryAcquireIngestJobLease,
} from "@/lib/server/ingest-redis";
import {
  findNextQueuedJobId,
  getIngestJob,
  markJobAwaitingReview,
  markJobComplete,
  markJobFailed,
  revertJobToQueued,
  patchIngestTelemetry,
  scheduleJobRetry,
  setJobStage,
  tryClaimJob,
  updateJobRowProgress,
} from "@/lib/server/ingest-repository";
import {
  buildConfidenceSummary,
  categorizeIngestWarnings,
  duplicateRowsInBatchCount,
  errorCodeToFailureCategory,
  IngestStageTimer,
  ingestLogEvent,
  redactForIngestLog,
} from "@/lib/server/ingest-telemetry";
import {
  crmProjectionFromAccountDbRow,
  deleteAccountsForIngestJob,
  mergeCompanyNode,
  type CrmAccountProjection,
  upsertCrmAccountBatch,
} from "@/lib/server/neo4j-crm";
import { getOptionalNeo4jDriver } from "@/lib/server/neo4j";
import {
  accountPgRowToPersisted,
  fingerprintCanonicalTatraIngest,
  fingerprintCanonicalTatraSingleRow,
  fingerprintFromPersistedAccounts,
} from "@/lib/server/ingest-canonical-fingerprint";

function assignDuplicateGroups(
  rows: MappedAccountRow[],
): { duplicate_group_id: string | null; row_flags: Record<string, unknown> | null }[] {
  const keyToIndices = new Map<string, number[]>();
  rows.forEach((r, i) => {
    const k = r.match_key;
    const list = keyToIndices.get(k) ?? [];
    list.push(i);
    keyToIndices.set(k, list);
  });
  const out: {
    duplicate_group_id: string | null;
    row_flags: Record<string, unknown> | null;
  }[] = rows.map(() => ({ duplicate_group_id: null, row_flags: null }));
  for (const indices of keyToIndices.values()) {
    if (indices.length < 2) continue;
    const gid = randomUUID();
    for (const idx of indices) {
      out[idx] = {
        duplicate_group_id: gid,
        row_flags: {
          duplicate_in_batch: true,
          rules_applied: ["N-ACC-003", "N-ACC-004"],
        },
      };
    }
  }
  return out;
}

type IngestJobResult = {
  ok: boolean;
  skipped?: boolean;
  error?: string;
  awaiting_review?: boolean;
  retry_scheduled?: boolean;
};

async function handleJobFailure(
  client: PoolClient,
  jobId: string,
  options: {
    errorCode: string;
    message: string;
    detail?: unknown;
    transient: boolean;
    attemptCount: number;
  },
): Promise<IngestJobResult> {
  const errors = [
    {
      code: options.errorCode,
      message: options.message,
      detail: options.detail,
      transient: options.transient,
      attempt_count: options.attemptCount,
    },
  ];

  if (options.transient) {
    const result = await scheduleJobRetry(client, jobId, errors, {
      errorCode: options.errorCode,
      attemptCount: options.attemptCount,
      maxAttempts: getIngestWorkerMaxAttempts(),
      baseBackoffSeconds: getIngestWorkerBaseBackoffSeconds(),
    });
    if (result === "queued_for_retry") {
      return { ok: true, skipped: true, retry_scheduled: true };
    }
  }

  await markJobFailed(client, jobId, errors, options.errorCode);
  return { ok: false, error: options.errorCode };
}

async function recordIngestFailureTelemetry(
  client: PoolClient,
  jobId: string,
  timer: IngestStageTimer,
  errorCode: string,
  failureStage: string,
): Promise<void> {
  await patchIngestTelemetry(client, jobId, {
    stages_ms: timer.stages_ms,
    total_ms: timer.totalMs(),
    failure_stage: failureStage,
    failure_category: errorCodeToFailureCategory(errorCode),
    last_error_code: errorCode,
  });
  const payload = redactForIngestLog({
    job_id: jobId,
    error_code: errorCode,
    failure_stage: failureStage,
    failure_category: errorCodeToFailureCategory(errorCode),
    stages_ms: timer.stages_ms,
    total_ms: timer.totalMs(),
  }) as Record<string, unknown>;
  ingestLogEvent("warn", "ingest_job_failed", payload);
}

/** Per-job Redis lease — optional (`plan/backend_plan.md` §10). */
async function withIngestJobLease(
  client: PoolClient,
  jobId: string,
  run: () => Promise<IngestJobResult>,
): Promise<IngestJobResult> {
  const redis = getOptionalRedis();
  let leaseHeld = false;
  if (redis) {
    leaseHeld = await tryAcquireIngestJobLease(redis, jobId, 300);
    if (!leaseHeld) {
      await revertJobToQueued(client, jobId);
      return { ok: true, skipped: true, error: "ingest_lease_held" };
    }
  }
  try {
    return await run();
  } finally {
    if (leaseHeld && redis) {
      await releaseIngestJobLease(redis, jobId).catch(() => {});
    }
  }
}

export async function processIngestJob(
  client: PoolClient,
  jobId: string,
): Promise<IngestJobResult> {
  const claimed = await tryClaimJob(client, jobId);
  if (!claimed) {
    const existing = await getIngestJob(client, jobId);
    if (!existing) return { ok: false, error: "Job not found" };
    return { ok: true, skipped: true };
  }

  return withIngestJobLease(client, jobId, async () => {
  const job = claimed;
  const attemptCount = job.attempt_count ?? 1;
  const timer = new IngestStageTimer();
  const runStartedAt = new Date().toISOString();
  const confidenceThreshold = getIngestMappingConfidenceThreshold();
  await patchIngestTelemetry(client, jobId, { run_started_at: runStartedAt });
  ingestLogEvent("info", "ingest_job_claimed", {
    job_id: jobId,
    attempt_count: attemptCount,
  });

  const storagePath = job.storage_path;
  if (!storagePath) {
    await recordIngestFailureTelemetry(
      client,
      jobId,
      timer,
      "INGEST_STORAGE_PATH_MISSING",
      "preflight",
    );
    return handleJobFailure(client, jobId, {
      errorCode: "INGEST_STORAGE_PATH_MISSING",
      message: "Ingest job has no storage_path",
      transient: false,
      attemptCount,
    });
  }

  await setJobStage(client, jobId, "analyze");

  let content: string;
  try {
    content = await readIngestFileText(storagePath);
  } catch {
    timer.tick("storage_read");
    await recordIngestFailureTelemetry(
      client,
      jobId,
      timer,
      "INGEST_FILE_READ_FAILED",
      "storage_read",
    );
    return handleJobFailure(client, jobId, {
      errorCode: "INGEST_FILE_READ_FAILED",
      message: "Stored CSV file could not be read",
      detail: { path: storagePath },
      transient: true,
      attemptCount,
    });
  }
  timer.tick("storage_read");

  let records: Record<string, string>[];
  try {
    records = parseCsvContent(content);
  } catch (e) {
    timer.tick("csv_parse");
    await recordIngestFailureTelemetry(
      client,
      jobId,
      timer,
      "INGEST_PARSE_FAILED",
      "csv_parse",
    );
    return handleJobFailure(client, jobId, {
      errorCode: "INGEST_PARSE_FAILED",
      message: "CSV parse failed",
      detail: String(e),
      transient: false,
      attemptCount,
    });
  }
  timer.tick("csv_parse");

  if (records.length === 0) {
    await recordIngestFailureTelemetry(
      client,
      jobId,
      timer,
      "INGEST_EMPTY_CSV",
      "csv_parse",
    );
    return handleJobFailure(client, jobId, {
      errorCode: "INGEST_EMPTY_CSV",
      message: "CSV has no data rows",
      transient: false,
      attemptCount,
    });
  }
  await updateJobRowProgress(client, jobId, 0, records.length);

  const headers = Object.keys(records[0]!);
  const approved = parseApprovedIngestMapping(job.mapping);

  let profile: CsvProfile = detectProfile(headers);
  if (approved?.type === "preset" && profile === "unknown") {
    profile = approved.preset;
  }

  let mapped: MappedAccountRow[] | null = null;
  let analyzerResult: ReturnType<typeof analyzeIngestSchema> | null = null;

  if (approved?.type === "columns") {
    mapped = mapRowsFromColumnMap(
      records,
      approved.tatra,
      approved.extensions,
    );
  }

  if (mapped === null) {
    if (profile === "company_a" || profile === "company_b") {
      mapped = mapPresetProfileToRows(profile, records);
    }
  }

  if (mapped === null && !approved) {
    await setJobStage(client, jobId, "map");
    if (!isIngestAnalyzerEnabled()) {
      timer.tick("mapping");
      const proposedPatchDisabled = {
        mapping: {
          columns: {
            account_name: "",
          },
        },
      };
      const baseTmAnalyzerOff =
        job.table_metadata && typeof job.table_metadata === "object"
          ? ({ ...job.table_metadata } as Record<string, unknown>)
          : {};
      const okAnalyzerOff = await markJobAwaitingReview(client, jobId, {
        ...baseTmAnalyzerOff,
        headers,
        row_count: records.length,
        sample_rows: records.slice(0, 3),
        review_hint:
          "Automatic schema analysis is disabled (INGEST_ANALYZER_ENABLED=false). PATCH with { \"mapping\": { \"preset\": \"company_a\" | \"company_b\" } } or column mapping.",
        telemetry: {
          run_started_at: runStartedAt,
          stages_ms: timer.stages_ms,
          total_ms: timer.totalMs(),
          source_rows: records.length,
          analyzer_disabled: true,
        },
      }, {
        blockingReasons: ["UNSUPPORTED_FILE_SHAPE"],
        proposedPatch: proposedPatchDisabled,
      });
      if (!okAnalyzerOff) {
        await recordIngestFailureTelemetry(
          client,
          jobId,
          timer,
          "INGEST_REVIEW_TRANSITION_FAILED",
          "mapping",
        );
        return handleJobFailure(client, jobId, {
          errorCode: "INGEST_REVIEW_TRANSITION_FAILED",
          message: "Failed transitioning job to awaiting_review",
          transient: true,
          attemptCount,
        });
      }
      ingestLogEvent("info", "ingest_job_awaiting_review", {
        job_id: jobId,
        review_reasons: ["UNSUPPORTED_FILE_SHAPE"],
      });
      return { ok: true, awaiting_review: true };
    }
    analyzerResult = analyzeIngestSchema(records, headers);
    await replaceIngestMetadataFromAnalysis(client, jobId, analyzerResult);
    if (analyzerResult.reviewRequired) {
      timer.tick("mapping");
      const proposedPatch = {
        mapping: {
          columns: analyzerResult.tatra,
          extensions: analyzerResult.extensions,
        },
      };
      const baseTm =
        job.table_metadata && typeof job.table_metadata === "object"
          ? ({ ...job.table_metadata } as Record<string, unknown>)
          : {};
      const ok = await markJobAwaitingReview(client, jobId, {
        ...baseTm,
        headers,
        row_count: records.length,
        sample_rows: records.slice(0, 3),
        review_reasons: analyzerResult.reviewReasons,
        missing_required: analyzerResult.missingRequired,
        conflicts: analyzerResult.conflicts,
        proposed_mapping: proposedPatch.mapping,
        telemetry: {
          run_started_at: runStartedAt,
          stages_ms: timer.stages_ms,
          total_ms: timer.totalMs(),
          source_rows: records.length,
          confidence_summary: buildConfidenceSummary(
            analyzerResult,
            confidenceThreshold,
          ),
        },
      }, {
        blockingReasons: analyzerResult.reviewReasons,
        proposedPatch,
      });
      if (!ok) {
        await recordIngestFailureTelemetry(
          client,
          jobId,
          timer,
          "INGEST_REVIEW_TRANSITION_FAILED",
          "mapping",
        );
        return handleJobFailure(client, jobId, {
          errorCode: "INGEST_REVIEW_TRANSITION_FAILED",
          message: "Failed transitioning job to awaiting_review",
          transient: true,
          attemptCount,
        });
      }
      ingestLogEvent("info", "ingest_job_awaiting_review", {
        job_id: jobId,
        review_reasons: analyzerResult.reviewReasons,
      });
      return { ok: true, awaiting_review: true };
    }

    mapped = mapRowsFromColumnMap(
      records,
      analyzerResult.tatra,
      analyzerResult.extensions,
    );
  }

  if (profile === "unknown" && !approved && (!mapped || mapped.length === 0)) {
    timer.tick("mapping");
    const proposedPatch = {
      mapping: {
        columns: {
          account_name: "",
        },
      },
    };
    const baseTmUnknown =
      job.table_metadata && typeof job.table_metadata === "object"
        ? ({ ...job.table_metadata } as Record<string, unknown>)
        : {};
    const ok = await markJobAwaitingReview(client, jobId, {
      ...baseTmUnknown,
      headers,
      row_count: records.length,
      sample_rows: records.slice(0, 3),
      review_hint:
        'PATCH with body { "mapping": { "preset": "company_a" } } or { "mapping": { "columns": { "account_name": "<CSV header>", ... }, "extensions": { "ext_key": "<header>" } } }',
      telemetry: {
        run_started_at: runStartedAt,
        stages_ms: timer.stages_ms,
        total_ms: timer.totalMs(),
        source_rows: records.length,
      },
    }, {
      blockingReasons: ["UNSUPPORTED_FILE_SHAPE"],
      proposedPatch,
    });
    if (!ok) {
      await recordIngestFailureTelemetry(
        client,
        jobId,
        timer,
        "INGEST_REVIEW_TRANSITION_FAILED",
        "mapping",
      );
      return handleJobFailure(client, jobId, {
        errorCode: "INGEST_REVIEW_TRANSITION_FAILED",
        message: "Failed transitioning job to awaiting_review",
        transient: true,
        attemptCount,
      });
    }
    ingestLogEvent("info", "ingest_job_awaiting_review", {
      job_id: jobId,
      review_reasons: ["UNSUPPORTED_FILE_SHAPE"],
    });
    return { ok: true, awaiting_review: true };
  }

  if (!mapped || mapped.length === 0) {
    timer.tick("mapping");
    await recordIngestFailureTelemetry(
      client,
      jobId,
      timer,
      "INGEST_NO_MAPPED_ROWS",
      "mapping",
    );
    return handleJobFailure(client, jobId, {
      errorCode: "INGEST_NO_MAPPED_ROWS",
      message: "No account rows could be mapped from CSV",
      detail: {
        headers,
        profile,
        had_approved_mapping: Boolean(approved),
      },
      transient: false,
      attemptCount,
    });
  }

  const dupMeta = assignDuplicateGroups(mapped);
  timer.tick("mapping");

  const companyRow = await client.query<{ id: string; name: string; slug: string }>(
    `SELECT id, name, slug FROM companies WHERE id = $1`,
    [job.company_id],
  );
  const c = companyRow.rows[0];
  if (!c) {
    await recordIngestFailureTelemetry(
      client,
      jobId,
      timer,
      "INGEST_COMPANY_MISSING",
      "mapping",
    );
    return handleJobFailure(client, jobId, {
      errorCode: "INGEST_COMPANY_MISSING",
      message: "Company not found for ingest job",
      transient: false,
      attemptCount,
    });
  }
  const companyId = c.id;
  const companyName = c.name;
  const companySlug = c.slug;

  const warnings: unknown[] = [];
  const driver = getOptionalNeo4jDriver();
  if (!driver) {
    warnings.push({
      message:
        "Neo4j not configured (NEO4J_* env); CRM subgraph projection skipped",
    });
  }

  let crmRows: CrmAccountProjection[] = [];
  let rowsSkippedDuplicate = 0;
  let rowsInsertedCount = 0;

  await client.query("BEGIN");
  try {
    await setJobStage(client, jobId, "load_relational");
    if (approved?.type === "columns") {
      await replaceIngestMetadataFromColumnMap(
        client,
        jobId,
        approved.tatra,
        approved.extensions,
      );
    } else if (analyzerResult) {
      // Already persisted before review decision; keep for deterministic audit.
    } else if (profile === "company_a" || profile === "company_b") {
      await replaceStubIngestMetadata(client, jobId, profile);
    }

    await client.query(`DELETE FROM accounts WHERE ingest_job_id = $1`, [jobId]);

    const priorRows = await client.query(
      `
      SELECT id, ingest_job_id, duplicate_group_id,
             account_name, display_account_name, match_key, owner, rank,
             engagement_temperature, last_activity, state, segment, category,
             territory, extensions, tatra_row_fingerprint
      FROM accounts
      WHERE company_id = $1
      `,
      [companyId],
    );
    /** First Postgres row per Tatra fingerprint (relational dedupe key). */
    const fpToAccountRow = new Map<string, Record<string, unknown>>();
    for (const raw of priorRows.rows) {
      const r = raw as Record<string, unknown>;
      const stored = r.tatra_row_fingerprint;
      const fp =
        stored != null && String(stored).trim() !== ""
          ? String(stored)
          : fingerprintFromPersistedAccounts(companyId, [
              accountPgRowToPersisted(r),
            ]);
      if (!fpToAccountRow.has(fp)) {
        fpToAccountRow.set(fp, r);
      }
    }

    crmRows = [];
    rowsSkippedDuplicate = 0;
    rowsInsertedCount = 0;

    for (let ri = 0; ri < mapped.length; ri++) {
      const row = mapped[ri]!;
      const dup = dupMeta[ri]!;
      const rowFp = fingerprintCanonicalTatraSingleRow(companyId, row);
      if (fpToAccountRow.has(rowFp)) {
        rowsSkippedDuplicate += 1;
        const existingDb = fpToAccountRow.get(rowFp)!;
        crmRows.push(
          crmProjectionFromAccountDbRow(existingDb, {
            companyId,
            companyDisplayName: companyName,
            sourceRowNumber: row.sourceRowNumber,
            fallbackIngestJobId: jobId,
          }),
        );
        if ((ri + 1) % 100 === 0 || ri === mapped.length - 1) {
          await updateJobRowProgress(client, jobId, ri + 1, mapped.length);
        }
        continue;
      }

      const ins = await client.query<{ id: string }>(
        `
        INSERT INTO accounts (
          company_id, ingest_job_id, source_row_number,
          account_name, display_account_name, match_key,
          owner, rank, engagement_temperature, last_activity,
          state, segment, category, territory,
          extensions, row_flags, duplicate_group_id, tatra_row_fingerprint
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::date, $11, $12, $13, $14, $15::jsonb, $16::jsonb, $17, $18)
        RETURNING id
        `,
        [
          companyId,
          jobId,
          row.sourceRowNumber,
          row.account_name,
          row.display_account_name,
          row.match_key,
          row.owner,
          row.rank,
          row.engagement_temperature,
          row.last_activity,
          row.state,
          row.segment,
          row.category,
          row.territory,
          JSON.stringify(row.extensions),
          dup.row_flags ? JSON.stringify(dup.row_flags) : null,
          dup.duplicate_group_id,
          rowFp,
        ],
      );

      const id = ins.rows[0]!.id;
      rowsInsertedCount += 1;
      const insertedSnapshot: Record<string, unknown> = {
        id,
        ingest_job_id: jobId,
        duplicate_group_id: dup.duplicate_group_id ?? null,
        account_name: row.account_name,
        display_account_name: row.display_account_name,
        match_key: row.match_key,
        owner: row.owner,
        rank: row.rank,
        engagement_temperature: row.engagement_temperature,
        last_activity: row.last_activity,
        state: row.state,
        segment: row.segment,
        category: row.category,
        territory: row.territory,
        extensions: row.extensions,
      };
      fpToAccountRow.set(rowFp, insertedSnapshot);

      crmRows.push({
        company_id: companyId,
        company_display_name: companyName,
        account_row_id: id,
        ingest_job_id: jobId,
        source_row_number: row.sourceRowNumber,
        account_name: row.account_name,
        display_account_name: row.display_account_name,
        match_key: row.match_key,
        owner: row.owner,
        rank: row.rank,
        engagement_temperature: row.engagement_temperature,
        last_activity: row.last_activity,
        state: row.state,
        segment: row.segment,
        category: row.category,
        territory: row.territory,
        extensions_json: JSON.stringify(row.extensions),
        duplicate_group_id: dup.duplicate_group_id,
      });

      if ((ri + 1) % 100 === 0 || ri === mapped.length - 1) {
        await updateJobRowProgress(client, jobId, ri + 1, mapped.length);
      }
    }

    if (rowsSkippedDuplicate > 0) {
      warnings.push({
        message: `${rowsSkippedDuplicate} CSV row(s) skipped for Postgres (Tatra fingerprint already exists). Neo4j projection still runs for those rows to repair graph drift.`,
        duplicate_rows_skipped: rowsSkippedDuplicate,
      });
    }

    await client.query("COMMIT");
    timer.tick("load_relational");

    if (driver) {
      try {
        await setJobStage(client, jobId, "project_graph");
        await mergeCompanyNode(driver, companyId, companyName, companySlug);
        await deleteAccountsForIngestJob(driver, jobId);
        const batchSize = 50;
        for (let i = 0; i < crmRows.length; i += batchSize) {
          await upsertCrmAccountBatch(driver, crmRows.slice(i, i + batchSize));
        }
      } catch (e) {
        warnings.push({
          message: "Neo4j CRM projection failed",
          detail: String(e),
        });
      }
    }
    timer.tick("project_graph");
  } catch (e) {
    await client.query("ROLLBACK");
    timer.tick("load_relational");
    await recordIngestFailureTelemetry(
      client,
      jobId,
      timer,
      "INGEST_LOAD_FAILED",
      "load_relational",
    );
    return handleJobFailure(client, jobId, {
      errorCode: "INGEST_LOAD_FAILED",
      message: "Failed loading mapped rows into database",
      detail: String(e),
      transient: true,
      attemptCount,
    });
  }

  if (shouldDeleteIngestFileOnComplete()) {
    try {
      await deleteIngestFile(storagePath);
    } catch (e) {
      warnings.push({
        message: "Input file cleanup failed after completion",
        detail: String(e),
      });
    }
  }
  timer.tick("finalize");

  const dupCount = duplicateRowsInBatchCount(dupMeta);
  const warnCats = categorizeIngestWarnings(warnings);
  await patchIngestTelemetry(client, jobId, {
    stages_ms: timer.stages_ms,
    total_ms: timer.totalMs(),
    source_rows: records.length,
    mapped_rows: mapped.length,
    rows_inserted: rowsInsertedCount,
    rows_graph_upserted: crmRows.length,
    rows_skipped_duplicate: rowsSkippedDuplicate || undefined,
    rows_in_duplicate_groups: dupCount,
    warnings_by_category: warnCats,
    ...(analyzerResult
      ? {
          confidence_summary: buildConfidenceSummary(
            analyzerResult,
            confidenceThreshold,
          ),
        }
      : {}),
  });

  const canonFp = fingerprintCanonicalTatraIngest(companyId, mapped);
  await client.query(
    `UPDATE ingest_jobs SET canonical_fingerprint = $2 WHERE id = $1`,
    [jobId, canonFp],
  );

  await markJobComplete(client, jobId, rowsInsertedCount, warnings);
  ingestLogEvent("info", "ingest_job_complete", {
    job_id: jobId,
    rows_loaded: rowsInsertedCount,
    rows_graph_upserted: crmRows.length,
    rows_skipped_duplicate: rowsSkippedDuplicate,
    total_ms: timer.totalMs(),
    warnings_by_category: warnCats,
  });
  return { ok: true };
  });
}

export async function processNextQueuedJob(
  client: PoolClient,
): Promise<{
  processed: boolean;
  jobId?: string;
  awaiting_review?: boolean;
}> {
  const nextId = await findNextQueuedJobId(client);
  if (!nextId) return { processed: false };
  const r = await processIngestJob(client, nextId);
  const loaded =
    r.ok && !r.skipped && !r.awaiting_review;
  return {
    processed: loaded,
    jobId: nextId,
    awaiting_review: r.awaiting_review,
  };
}
