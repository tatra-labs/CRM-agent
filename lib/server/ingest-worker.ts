import { readFile } from "node:fs/promises";

import type { Driver } from "neo4j-driver";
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
import { getNeo4jDatabaseName, getOptionalNeo4jDriver } from "@/lib/server/neo4j";

type SyncNeoRow = {
  company_id: string;
  account_row_id: string;
  account_name: string;
  match_key: string;
  rank: string | null;
  state: string | null;
};

async function mergeCompanyNode(
  driver: Driver,
  companyId: string,
  name: string,
  slug: string,
) {
  const db = getNeo4jDatabaseName();
  const session = driver.session({ database: db });
  try {
    await session.executeWrite(async (tx) => {
      await tx.run(
        `
        MERGE (c:Company {company_id: $companyId})
        SET c.name = $name, c.slug = $slug
        `,
        { companyId, name, slug },
      );
    });
  } finally {
    await session.close();
  }
}

async function flushNeo4jCrmBatch(driver: Driver, rows: SyncNeoRow[]) {
  if (rows.length === 0) return;
  const db = getNeo4jDatabaseName();
  const session = driver.session({ database: db });
  try {
    await session.executeWrite(async (tx) => {
      await tx.run(
        `
        UNWIND $rows AS row
        MERGE (n:AccountName {company_id: row.company_id, match_key: row.match_key})
        MERGE (a:Account {account_row_id: row.account_row_id})
        SET a.company_id = row.company_id,
            a.account_name = row.account_name,
            a.match_key = row.match_key,
            a.rank = row.rank,
            a.state = row.state
        WITH row, a, n
        MATCH (c:Company {company_id: row.company_id})
        MERGE (a)-[:BELONGS_TO]->(c)
        MERGE (a)-[:IDENTIFIED_BY]->(n)
        `,
        {
          rows: rows.map((r) => ({
            company_id: r.company_id,
            account_row_id: r.account_row_id,
            account_name: r.account_name,
            match_key: r.match_key,
            rank: r.rank,
            state: r.state,
          })),
        },
      );
    });
  } finally {
    await session.close();
  }
}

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
  } else {
    try {
      await mergeCompanyNode(driver, companyId, companyName, companySlug);
    } catch (e) {
      warnings.push({
        message: "Neo4j Company merge failed (rows still in Postgres)",
        detail: String(e),
      });
    }
  }

  await client.query("BEGIN");
  try {
    if (profile === "company_a" || profile === "company_b") {
      await replaceStubIngestMetadata(client, jobId, profile);
    }

    await client.query(`DELETE FROM accounts WHERE ingest_job_id = $1`, [jobId]);

    const neoBatch: SyncNeoRow[] = [];
    const batchSize = 50;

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
      neoBatch.push({
        company_id: companyId,
        account_row_id: id,
        account_name: row.account_name,
        match_key: row.match_key,
        rank: row.rank,
        state: row.state,
      });

      if (driver && neoBatch.length >= batchSize) {
        const chunk = neoBatch.splice(0, batchSize);
        try {
          await flushNeo4jCrmBatch(driver, chunk);
        } catch (e) {
          warnings.push({ message: "Neo4j batch upsert failed", detail: String(e) });
        }
      }
    }

    await client.query("COMMIT");

    if (driver && neoBatch.length > 0) {
      try {
        await flushNeo4jCrmBatch(driver, neoBatch);
      } catch (e) {
        warnings.push({ message: "Neo4j batch upsert failed", detail: String(e) });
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
