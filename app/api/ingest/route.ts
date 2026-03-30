import { NextResponse } from "next/server";
import { z } from "zod";

import { shouldAutoProcessIngestAfterUpload } from "@/lib/env";
import { resolveOrCreateCompany } from "@/lib/server/company-resolve";
import { jsonError } from "@/lib/server/errors";
import { getPool } from "@/lib/server/db";
import {
  findDuplicateIngestJob,
  getIngestJob,
  insertIngestJob,
  listIngestJobs,
} from "@/lib/server/ingest-repository";
import { fingerprintCanonicalTatraIngest } from "@/lib/server/ingest-canonical-fingerprint";
import { fingerprintIngestFileContent } from "@/lib/server/ingest-content-fingerprint";
import {
  detectProfile,
  mapPresetProfileToRows,
  mapRowsFromColumnMap,
  parseApprovedIngestMapping,
  parseCsvContent,
} from "@/lib/server/ingest-csv";
import { putIngestFile, storageMetadataForTable } from "@/lib/server/ingest-storage";
import { resolveAuth } from "@/lib/server/auth";
import { processIngestJob } from "@/lib/server/ingest-worker";

import type { IngestJobAcceptResponse, IngestListResponse } from "@/lib/types/api";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(request: Request) {
  const auth = await resolveAuth(request);
  if (!auth.ok) {
    return jsonError(auth.status, "UNAUTHORIZED", auth.message);
  }

  const pool = getPool();
  if (!pool) {
    const body: IngestListResponse = { data: [] };
    return NextResponse.json(body);
  }

  const url = new URL(request.url);
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 50, 1), 200);

  const client = await pool.connect();
  try {
    const data = await listIngestJobs(client, limit);
    const body: IngestListResponse = { data };
    return NextResponse.json(body);
  } finally {
    client.release();
  }
}

export async function POST(request: Request) {
  const auth = await resolveAuth(request);
  if (!auth.ok) {
    return jsonError(auth.status, "UNAUTHORIZED", auth.message);
  }

  const pool = getPool();
  if (!pool) {
    return jsonError(503, "SERVICE_UNAVAILABLE", "Database not configured");
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return jsonError(400, "VALIDATION", "Expected multipart/form-data");
  }

  const fileEntry = formData.get("file");
  const companyNameRaw = formData.get("company_name");
  const ingestMappingRaw = formData.get("ingest_mapping");

  if (!(fileEntry instanceof File) || fileEntry.size === 0) {
    return jsonError(400, "VALIDATION", "Field `file` must be a non-empty CSV upload");
  }

  const nameParse = z.string().min(1).safeParse(
    typeof companyNameRaw === "string" ? companyNameRaw.trim() : "",
  );
  if (!nameParse.success) {
    return jsonError(400, "VALIDATION", "Field `company_name` is required");
  }
  const companyName = nameParse.data;

  const filename =
    fileEntry.name && fileEntry.name.length > 0 ? fileEntry.name : "upload.csv";

  const buf = Buffer.from(await fileEntry.arrayBuffer());
  const contentSha256 = fingerprintIngestFileContent(buf);

  let records: Record<string, string>[];
  try {
    records = parseCsvContent(buf.toString("utf8"));
  } catch {
    return jsonError(400, "VALIDATION", "CSV could not be parsed");
  }
  if (records.length === 0) {
    return jsonError(400, "VALIDATION", "CSV has no data rows");
  }

  const profile = detectProfile(Object.keys(records[0]!));

  let mappingHint: ReturnType<typeof parseApprovedIngestMapping> = null;
  if (typeof ingestMappingRaw === "string" && ingestMappingRaw.trim()) {
    try {
      mappingHint = parseApprovedIngestMapping(JSON.parse(ingestMappingRaw));
    } catch {
      /* invalid JSON or shape — dedupe falls back to byte hash + auto-detected profile */
    }
  }

  const client = await pool.connect();
  try {
    const company = await resolveOrCreateCompany(client, companyName);

    let canonicalFingerprintResolved: string | null = null;
    if (mappingHint?.type === "columns") {
      const mappedHint = mapRowsFromColumnMap(
        records,
        mappingHint.tatra,
        mappingHint.extensions,
      );
      if (mappedHint.length > 0) {
        canonicalFingerprintResolved = fingerprintCanonicalTatraIngest(
          company.id,
          mappedHint,
        );
      }
    } else if (mappingHint?.type === "preset") {
      canonicalFingerprintResolved = fingerprintCanonicalTatraIngest(
        company.id,
        mapPresetProfileToRows(mappingHint.preset, records),
      );
    } else if (profile === "company_a" || profile === "company_b") {
      canonicalFingerprintResolved = fingerprintCanonicalTatraIngest(
        company.id,
        mapPresetProfileToRows(profile, records),
      );
    }

    const existing = await findDuplicateIngestJob(
      client,
      company.id,
      contentSha256,
      canonicalFingerprintResolved,
    );
    if (existing) {
      const body: IngestJobAcceptResponse = {
        job_id: existing.id,
        status: existing.status,
        deduplicated: true,
        message:
          "Already ingested for this company: same CSV bytes and/or the same Tatra account data. No new job or database changes.",
      };
      return NextResponse.json(body, { status: 200 });
    }

    const { id: jobId } = await insertIngestJob(client, {
      companyId: company.id,
      filename,
      storagePath: null,
      contentSha256,
      canonicalFingerprint: canonicalFingerprintResolved,
    });

    let putResult;
    try {
      putResult = await putIngestFile(jobId, filename, buf);
    } catch (error) {
      await client.query(
        `UPDATE ingest_jobs
         SET status = 'failed',
             stage = null,
             errors = $2::jsonb,
             updated_at = now()
         WHERE id = $1`,
        [
          jobId,
          JSON.stringify([
            {
              message: "Failed to persist uploaded CSV to durable storage",
              detail: String(error),
            },
          ]),
        ],
      );
      return jsonError(
        502,
        "INGEST_STORAGE_PERSIST_FAILED",
        "Upload accepted but file persistence failed",
        { job_id: jobId },
      );
    }

    const mergedTableMetadata = JSON.stringify(
      storageMetadataForTable(putResult.backend, putResult.bytes),
    );

    await client.query(
      `UPDATE ingest_jobs
       SET storage_path = $2,
           table_metadata = COALESCE(table_metadata, '{}'::jsonb) || $3::jsonb,
           updated_at = now()
       WHERE id = $1`,
      [jobId, putResult.storagePath, mergedTableMetadata],
    );

    let deliveryMode: "inline" | "async" = "async";
    let inlineMessage = "Job accepted; the scheduled worker will pick it up.";
    if (shouldAutoProcessIngestAfterUpload()) {
      deliveryMode = "inline";
      await processIngestJob(client, jobId);
      const after = await getIngestJob(client, jobId);
      const st = after?.status ?? "queued";
      if (st === "complete") {
        inlineMessage = "Ingest finished successfully.";
      } else if (st === "awaiting_review") {
        inlineMessage =
          "Mapping needs review — submit the PATCH JSON below when ready.";
      } else if (st === "failed") {
        inlineMessage =
          "Ingest failed — see job errors in the detail panel.";
      } else if (st === "queued") {
        inlineMessage =
          "Job could not run inline (e.g. lock); still queued for the worker.";
        deliveryMode = "async";
      } else {
        inlineMessage = `Job status: ${st}.`;
      }
      const body: IngestJobAcceptResponse = {
        job_id: jobId,
        status: st,
        message: inlineMessage,
        delivery_mode: deliveryMode,
        final_status: st,
      };
      return NextResponse.json(body, { status: 202 });
    }

    const body: IngestJobAcceptResponse = {
      job_id: jobId,
      status: "queued",
      message: inlineMessage,
      delivery_mode: deliveryMode,
    };
    return NextResponse.json(body, { status: 202 });
  } finally {
    client.release();
  }
}
