import { readFile } from "node:fs/promises";

import type { PoolClient } from "pg";

import {
  detectProfile,
  mapCompanyARow,
  mapCompanyBRow,
  type MappedAccountRow,
  parseCsvContent,
} from "@/lib/server/ingest-csv";
import { replaceStubIngestMetadata } from "@/lib/server/ingest-mapping-repository";
import {
  findNextQueuedJobId,
  getIngestJob,
  markJobComplete,
  markJobFailed,
  tryClaimJob,
} from "@/lib/server/ingest-repository";
import {
  deleteAccountsForIngestJob,
  mergeCompanyNode,
  type CrmAccountProjection,
  upsertCrmAccountBatch,
} from "@/lib/server/neo4j-crm";
import { getOptionalNeo4jDriver } from "@/lib/server/neo4j";

function mapRecordsToRows(
  profile: ReturnType<typeof detectProfile>,
  records: Record<string, string>[],
): MappedAccountRow[] {
  const out: MappedAccountRow[] = [];
  if (profile === "company_a") {
    for (let i = 0; i < records.length; i++) {
      const m = mapCompanyARow(records[i]!, i);
      if (m) out.push(m);
    }
    return out;
  }
  if (profile === "company_b") {
    for (let i = 0; i < records.length; i++) {
      const m = mapCompanyBRow(records[i]!, i);
      if (m) out.push(m);
    }
    return out;
  }
  return out;
}

export async function processIngestJob(
  client: PoolClient,
  jobId: string,
): Promise<{ ok: boolean; skipped?: boolean; error?: string }> {
  const claimed = await tryClaimJob(client, jobId);
  if (!claimed) {
    const existing = await getIngestJob(client, jobId);
    if (!existing) return { ok: false, error: "Job not found" };
    return { ok: true, skipped: true };
  }

  const job = claimed;
  const storagePath = job.storage_path;
  if (!storagePath) {
    await markJobFailed(client, jobId, [
      { message: "Ingest job has no storage_path" },
    ]);
    return { ok: false, error: "missing storage_path" };
  }

  let content: string;
  try {
    content = await readFile(storagePath, "utf8");
  } catch {
    await markJobFailed(client, jobId, [
      { message: "Stored CSV file could not be read", path: storagePath },
    ]);
    return { ok: false, error: "file read failed" };
  }

  let records: Record<string, string>[];
  try {
    records = parseCsvContent(content);
  } catch (e) {
    await markJobFailed(client, jobId, [
      { message: "CSV parse failed", detail: String(e) },
    ]);
    return { ok: false, error: "parse failed" };
  }

  if (records.length === 0) {
    await markJobFailed(client, jobId, [{ message: "CSV has no data rows" }]);
    return { ok: false, error: "empty csv" };
  }

  const headers = Object.keys(records[0]!);
  const profile = detectProfile(headers);
  if (profile === "unknown") {
    await markJobFailed(client, jobId, [
      {
        message:
          "Unsupported CSV shape (expected Company A or Company B demo headers)",
        headers,
      },
    ]);
    return { ok: false, error: "unknown profile" };
  }

  const mapped = mapRecordsToRows(profile, records);
  if (mapped.length === 0) {
    await markJobFailed(client, jobId, [
      { message: "No account rows could be mapped from CSV" },
    ]);
    return { ok: false, error: "no rows" };
  }

  const companyRow = await client.query<{ id: string; name: string; slug: string }>(
    `SELECT id, name, slug FROM companies WHERE id = $1`,
    [job.company_id],
  );
  const c = companyRow.rows[0];
  if (!c) {
    await markJobFailed(client, jobId, [{ message: "Company not found for ingest job" }]);
    return { ok: false, error: "company missing" };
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

  await client.query("BEGIN");
  try {
    if (profile === "company_a" || profile === "company_b") {
      await replaceStubIngestMetadata(client, jobId, profile);
    }

    await client.query(`DELETE FROM accounts WHERE ingest_job_id = $1`, [jobId]);

    const crmRows: CrmAccountProjection[] = [];

    for (const row of mapped) {
      const ins = await client.query<{ id: string }>(
        `
        INSERT INTO accounts (
          company_id, ingest_job_id, source_row_number,
          account_name, display_account_name, match_key,
          owner, rank, engagement_temperature, last_activity,
          state, segment, category, territory,
          extensions
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::date, $11, $12, $13, $14, $15::jsonb)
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
        ],
      );

      const id = ins.rows[0]!.id;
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
        duplicate_group_id: null,
      });
    }

    await client.query("COMMIT");

    if (driver) {
      try {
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
  } catch (e) {
    await client.query("ROLLBACK");
    await markJobFailed(client, jobId, [{ message: String(e) }]);
    return { ok: false, error: "insert failed" };
  }

  await markJobComplete(client, jobId, mapped.length, warnings);
  return { ok: true };
}

export async function processNextQueuedJob(
  client: PoolClient,
): Promise<{ processed: boolean; jobId?: string }> {
  const nextId = await findNextQueuedJobId(client);
  if (!nextId) return { processed: false };
  await processIngestJob(client, nextId);
  return { processed: true, jobId: nextId };
}
