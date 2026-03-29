import { mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { NextResponse } from "next/server";
import { z } from "zod";

import { resolveOrCreateCompany } from "@/lib/server/company-resolve";
import { jsonError } from "@/lib/server/errors";
import { getPool } from "@/lib/server/db";
import { insertIngestJob, listIngestJobs } from "@/lib/server/ingest-repository";
import { resolveAuth } from "@/lib/server/auth";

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

  const client = await pool.connect();
  try {
    const company = await resolveOrCreateCompany(client, companyName);

    const dir = path.join(os.tmpdir(), "tatra-ingest");
    await mkdir(dir, { recursive: true });

    const { id: jobId } = await insertIngestJob(client, {
      companyId: company.id,
      filename,
      storagePath: null,
    });

    const storagePath = path.join(dir, `${jobId}.csv`);
    await writeFile(storagePath, buf);

    await client.query(
      `UPDATE ingest_jobs SET storage_path = $2, updated_at = now() WHERE id = $1`,
      [jobId, storagePath],
    );

    const body: IngestJobAcceptResponse = {
      job_id: jobId,
      status: "queued",
      message: "Job accepted",
    };
    return NextResponse.json(body, { status: 202 });
  } finally {
    client.release();
  }
}
