import type { PoolClient } from "pg";

import type { CompanyId } from "@/lib/types/api";

/**
 * Intersects requested ids with `companies` (`doc/backend-design.md` §2.5).
 * Returns a sorted, de-duplicated list for stable comparison.
 */
export async function normalizeSessionCompanyScope(
  client: PoolClient,
  scope: string[],
): Promise<CompanyId[]> {
  if (scope.length === 0) return [];
  const r = await client.query<{ id: string }>(
    `SELECT id FROM companies WHERE id = ANY($1::uuid[])`,
    [scope],
  );
  const ids = [...new Set(r.rows.map((row) => row.id))].sort();
  return ids as CompanyId[];
}

export function scopeArraysEqual(a: CompanyId[], b: CompanyId[]): boolean {
  if (a.length !== b.length) return false;
  const sa = [...a].sort();
  const sb = [...b].sort();
  return sa.every((v, i) => v === sb[i]);
}
