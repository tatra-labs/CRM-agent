import type { PoolClient } from "pg";

import type { AccountRow } from "@/lib/types/api";

/**
 * Legacy demo `company=a|b` maps to slugs seeded in `db/migrations/001_init.sql`.
 */
const LEGACY_COMPANY_SLUG: Record<"a" | "b", string> = {
  a: "company-a",
  b: "company-b",
};

export type ListAccountsParams = {
  tenantId: string;
  /** Parsed UUIDs from `company_ids` query (union). */
  companyIds: string[] | null;
  /** `company` from query: a | b | all */
  legacyCompany?: "a" | "b" | "all";
  /** Deprecated comma-separated slugs */
  legacySlugs: string[] | null;
  limit: number;
  offset: number;
  state?: string;
  rank?: string;
};

function formatDate(value: unknown): string | null {
  if (value == null) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === "string") return value.slice(0, 10);
  return String(value);
}

function rowToAccount(row: Record<string, unknown>): AccountRow {
  return {
    id: String(row.id),
    account_name: String(row.account_name),
    owner: row.owner == null ? null : String(row.owner),
    rank: row.rank == null ? null : String(row.rank),
    last_activity: formatDate(row.last_activity),
    state: row.state == null ? null : String(row.state),
    segment: row.segment == null ? null : String(row.segment),
    category: row.category == null ? null : String(row.category),
    territory: row.territory == null ? null : String(row.territory),
    extensions:
      row.extensions && typeof row.extensions === "object"
        ? (row.extensions as Record<string, unknown>)
        : {},
    ingest_job_id:
      row.ingest_job_id == null ? null : String(row.ingest_job_id),
    field_metadata_snapshot:
      row.field_metadata_snapshot &&
      typeof row.field_metadata_snapshot === "object"
        ? (row.field_metadata_snapshot as Record<string, unknown>)
        : undefined,
    created_at:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : undefined,
    updated_at:
      row.updated_at instanceof Date
        ? row.updated_at.toISOString()
        : undefined,
    source_filename:
      row.source_filename == null ? null : String(row.source_filename),
  };
}

export async function listAccounts(
  client: PoolClient,
  params: ListAccountsParams,
): Promise<{ rows: AccountRow[]; total: number }> {
  const { tenantId, limit, offset } = params;
  const conditions: string[] = ["c.tenant_id = $1"];
  const values: unknown[] = [tenantId];
  let p = 2;

  if (params.companyIds && params.companyIds.length > 0) {
    conditions.push(`a.company_id = ANY($${p}::uuid[])`);
    values.push(params.companyIds);
    p += 1;
  } else if (params.legacySlugs && params.legacySlugs.length > 0) {
    conditions.push(`c.slug = ANY($${p}::text[])`);
    values.push(params.legacySlugs);
    p += 1;
  } else if (params.legacyCompany === "a" || params.legacyCompany === "b") {
    conditions.push(`c.slug = $${p}`);
    values.push(LEGACY_COMPANY_SLUG[params.legacyCompany]);
    p += 1;
  }

  if (params.state) {
    conditions.push(`a.state = $${p}`);
    values.push(params.state);
    p += 1;
  }

  if (params.rank) {
    conditions.push(`a.rank = $${p}`);
    values.push(params.rank);
    p += 1;
  }

  const whereSql = conditions.join(" AND ");

  const countSql = `
    SELECT COUNT(*)::int AS n
    FROM accounts a
    INNER JOIN companies c ON c.id = a.company_id
    WHERE ${whereSql}
  `;

  const countResult = await client.query<{ n: number }>(countSql, values);
  const total = countResult.rows[0]?.n ?? 0;

  const listSql = `
    SELECT
      a.id,
      a.account_name,
      a.owner,
      a.rank,
      a.last_activity,
      a.state,
      a.segment,
      a.category,
      a.territory,
      a.extensions,
      a.ingest_job_id,
      a.field_metadata_snapshot,
      a.created_at,
      a.updated_at,
      NULL::text AS source_filename
    FROM accounts a
    INNER JOIN companies c ON c.id = a.company_id
    WHERE ${whereSql}
    ORDER BY a.account_name ASC
    LIMIT $${p}
    OFFSET $${p + 1}
  `;

  const listValues = [...values, limit, offset];
  const dataResult = await client.query(listSql, listValues);

  return {
    total,
    rows: dataResult.rows.map((row) =>
      rowToAccount(row as unknown as Record<string, unknown>),
    ),
  };
}

/** Resolve legacy `company` query param to slug (internal). */
export function legacyCompanySlug(
  legacy: "a" | "b" | "all" | undefined,
): string | null {
  if (legacy === "a" || legacy === "b") {
    return LEGACY_COMPANY_SLUG[legacy];
  }
  return null;
}
