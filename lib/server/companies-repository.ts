import type { PoolClient } from "pg";

import type { CompanyRecord } from "@/lib/types/api";

export async function listCompaniesForTenant(
  client: PoolClient,
  tenantId: string,
): Promise<CompanyRecord[]> {
  const r = await client.query<{
    id: string;
    name: string;
    created_at: Date;
  }>(
    `SELECT id, name, created_at
     FROM companies
     WHERE tenant_id = $1
     ORDER BY name ASC`,
    [tenantId],
  );
  return r.rows.map((row) => ({
    id: row.id,
    name: row.name,
    created_at: row.created_at.toISOString(),
  }));
}
