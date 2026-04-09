/**
 * Neo4j CRM subgraph — Company, Account, AccountName (`doc/design.md` §11).
 * Session/memory labels are out of scope here.
 */
import type { Driver } from "neo4j-driver";

import { getNeo4jDatabaseName } from "@/lib/server/neo4j";

/** One relational row projected to Neo4j `Account` + link to `AccountName` + `Company`. */
export type CrmAccountProjection = {
  company_id: string;
  company_display_name: string;
  account_row_id: string;
  ingest_job_id: string;
  source_row_number: number;
  account_name: string;
  display_account_name: string | null;
  match_key: string;
  owner: string | null;
  rank: string | null;
  engagement_temperature: string | null;
  last_activity: string | null;
  state: string | null;
  segment: string | null;
  category: string | null;
  territory: string | null;
  extensions_json: string;
  duplicate_group_id: string | null;
};

let schemaEnsured = false;

/**
 * Idempotent constraints + indexes (Neo4j 5+ `IF NOT EXISTS`).
 * Safe to call on every deploy; failures are logged and skipped (e.g. insufficient permissions).
 */
export async function ensureCrmSchema(driver: Driver): Promise<void> {
  if (schemaEnsured) return;

  const db = getNeo4jDatabaseName();
  const session = driver.session({ database: db });
  const ddl = [
    `CREATE CONSTRAINT company_company_id_unique IF NOT EXISTS
      FOR (c:Company) REQUIRE c.company_id IS UNIQUE`,
    `CREATE CONSTRAINT account_account_row_id_unique IF NOT EXISTS
      FOR (a:Account) REQUIRE a.account_row_id IS UNIQUE`,
    `CREATE CONSTRAINT accountname_company_match_unique IF NOT EXISTS
      FOR (n:AccountName) REQUIRE (n.company_id, n.match_key) IS UNIQUE`,
    `CREATE RANGE INDEX account_company_id IF NOT EXISTS FOR (a:Account) ON (a.company_id)`,
    `CREATE RANGE INDEX account_company_match IF NOT EXISTS FOR (a:Account) ON (a.company_id, a.match_key)`,
  ];

  try {
    for (const q of ddl) {
      try {
        await session.executeWrite((tx) => tx.run(q));
      } catch (e) {
        console.warn("[neo4j-crm] schema DDL skipped:", (e as Error).message);
      }
    }
    schemaEnsured = true;
  } finally {
    await session.close();
  }
}

/** Reset in tests if you need to re-run DDL. */
export function resetCrmSchemaCacheForTests(): void {
  schemaEnsured = false;
}

export async function mergeCompanyNode(
  driver: Driver,
  companyId: string,
  name: string,
  slug: string,
): Promise<void> {
  await ensureCrmSchema(driver);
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

/**
 * Removes `Account` nodes for a re-processed ingest job so UUIDs do not accumulate
 * (`doc/design.md` §11.6).
 */
export async function deleteAccountsForIngestJob(
  driver: Driver,
  jobId: string,
): Promise<void> {
  const db = getNeo4jDatabaseName();
  const session = driver.session({ database: db });
  try {
    await session.executeWrite(async (tx) => {
      await tx.run(
        `
        MATCH (a:Account {ingest_job_id: $jobId})
        DETACH DELETE a
        `,
        { jobId },
      );
    });
  } finally {
    await session.close();
  }
}

/**
 * Build CRM upsert payload from a Postgres `accounts` row (as returned by `pg`).
 * Used when relational dedupe skips INSERT but the graph still needs repair / sync.
 */
export function crmProjectionFromAccountDbRow(
  db: Record<string, unknown>,
  params: {
    companyId: string;
    companyDisplayName: string;
    /** CSV line number for this ingest pass (observability). */
    sourceRowNumber: number;
    /** When `db.ingest_job_id` is null, use this (e.g. current job id). */
    fallbackIngestJobId: string;
  },
): CrmAccountProjection {
  const last = db.last_activity;
  let lastStr: string | null = null;
  if (last instanceof Date) {
    lastStr = last.toISOString().slice(0, 10);
  } else if (typeof last === "string") {
    lastStr = last.slice(0, 10);
  } else if (last != null) {
    lastStr = String(last).slice(0, 10);
  }
  const ext = db.extensions;
  const extensionsJson =
    ext && typeof ext === "object" ? JSON.stringify(ext) : "{}";
  const dup = db.duplicate_group_id;
  const ij = db.ingest_job_id;

  return {
    company_id: params.companyId,
    company_display_name: params.companyDisplayName,
    account_row_id: String(db.id),
    ingest_job_id:
      ij != null && String(ij).trim() !== ""
        ? String(ij)
        : params.fallbackIngestJobId,
    source_row_number: params.sourceRowNumber,
    account_name: String(db.account_name ?? ""),
    display_account_name:
      db.display_account_name == null ? null : String(db.display_account_name),
    match_key: String(db.match_key ?? ""),
    owner: db.owner == null ? null : String(db.owner),
    rank: db.rank == null ? null : String(db.rank),
    engagement_temperature:
      db.engagement_temperature == null
        ? null
        : String(db.engagement_temperature),
    last_activity: lastStr,
    state: db.state == null ? null : String(db.state),
    segment: db.segment == null ? null : String(db.segment),
    category: db.category == null ? null : String(db.category),
    territory: db.territory == null ? null : String(db.territory),
    extensions_json: extensionsJson,
    duplicate_group_id: dup == null ? null : String(dup),
  };
}

function rowToParams(r: CrmAccountProjection) {
  return {
    company_id: r.company_id,
    company_display_name: r.company_display_name,
    account_row_id: r.account_row_id,
    ingest_job_id: r.ingest_job_id,
    source_row_number: r.source_row_number,
    account_name: r.account_name,
    display_account_name: r.display_account_name,
    match_key: r.match_key,
    owner: r.owner,
    rank: r.rank,
    engagement_temperature: r.engagement_temperature,
    last_activity: r.last_activity,
    state: r.state,
    segment: r.segment,
    category: r.category,
    territory: r.territory,
    extensions_json: r.extensions_json,
    duplicate_group_id: r.duplicate_group_id,
  };
}

export async function upsertCrmAccountBatch(
  driver: Driver,
  rows: CrmAccountProjection[],
): Promise<void> {
  if (rows.length === 0) return;
  await ensureCrmSchema(driver);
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
            a.ingest_job_id = row.ingest_job_id,
            a.source_row_number = row.source_row_number,
            a.account_name = row.account_name,
            a.display_account_name = row.display_account_name,
            a.match_key = row.match_key,
            a.owner = row.owner,
            a.rank = row.rank,
            a.engagement_temperature = row.engagement_temperature,
            a.last_activity = row.last_activity,
            a.state = row.state,
            a.segment = row.segment,
            a.category = row.category,
            a.territory = row.territory,
            a.extensions_json = row.extensions_json,
            a.company_display_name = row.company_display_name,
            a.duplicate_group_id = row.duplicate_group_id
        WITH row, a, n
        MATCH (c:Company {company_id: row.company_id})
        MERGE (a)-[:BELONGS_TO]->(c)
        MERGE (a)-[:IDENTIFIED_BY]->(n)
        `,
        { rows: rows.map(rowToParams) },
      );
    });
  } finally {
    await session.close();
  }
}
