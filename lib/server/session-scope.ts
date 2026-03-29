import type { PoolClient } from "pg";

import type { CompanyId } from "@/lib/types/api";

/**
 * Intersects requested ids with `companies` (`doc/backend-design.md` §2.5).
 * Returns a sorted, de-duplicated list for stable comparison.
 * Used for **`session_company_scope`** (ask/chat) and **`company_ids`** (accounts filter).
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

export type AccountsCompanyIdsFilter =
  | { mode: "all" }
  | { mode: "none" }
  | { mode: "subset"; ids: CompanyId[] };

/**
 * Resolves `GET /api/accounts?company_ids=...` (`doc/backend-design.md` §2.5).
 * - Param **absent** → all companies (subject to other filters).
 * - Param **present** but no valid UUIDs → **no rows** (do not widen to all).
 * - Valid UUIDs → intersected with **`companies`** (unknown ids dropped).
 */
export async function resolveAccountsCompanyIdsFilter(
  client: PoolClient,
  options: { paramPresent: boolean; parsedUuids: string[] | null },
): Promise<AccountsCompanyIdsFilter> {
  if (!options.paramPresent) {
    return { mode: "all" };
  }
  if (!options.parsedUuids || options.parsedUuids.length === 0) {
    return { mode: "none" };
  }
  const ids = await normalizeSessionCompanyScope(client, options.parsedUuids);
  if (ids.length === 0) {
    return { mode: "none" };
  }
  return { mode: "subset", ids };
}

export function scopeArraysEqual(a: CompanyId[], b: CompanyId[]): boolean {
  if (a.length !== b.length) return false;
  const sa = [...a].sort();
  const sb = [...b].sort();
  return sa.every((v, i) => v === sb[i]);
}
