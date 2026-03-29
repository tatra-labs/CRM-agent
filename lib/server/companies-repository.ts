import type { PoolClient } from "pg";

import type { CompanyRecord } from "@/lib/types/api";

export async function listCompanies(
  client: PoolClient,
): Promise<CompanyRecord[]> {
  const r = await client.query<{
    id: string;
    name: string;
    created_at: Date;
  }>(
    `SELECT id, name, created_at
     FROM companies
     ORDER BY name ASC`,
  );
  return r.rows.map((row) => ({
    id: row.id,
    name: row.name,
    created_at: row.created_at.toISOString(),
  }));
}
