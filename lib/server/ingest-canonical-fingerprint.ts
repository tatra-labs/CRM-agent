import { createHash } from "node:crypto";

import type { MappedAccountRow } from "@/lib/server/ingest-csv";

function stableStringifyExtensions(ext: Record<string, unknown>): string {
  const keys = Object.keys(ext).sort();
  const sorted: Record<string, unknown> = {};
  for (const k of keys) sorted[k] = ext[k];
  return JSON.stringify(sorted);
}

/** Stable signature for one row’s Tatra payload (matches worker-mapped fields; excludes source row index). */
function tatraRowSignature(row: MappedAccountRow): string {
  return JSON.stringify([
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
    stableStringifyExtensions(row.extensions),
  ]);
}

/**
 * Multiset hash of Tatra-mapped rows for a company — row order in the CSV does not matter.
 * Use rows from `mapPresetProfileToRows` so normalization matches the ingest worker for Company A/B.
 */
export function fingerprintCanonicalTatraIngest(
  companyId: string,
  rows: MappedAccountRow[],
): string {
  const multiset = rows
    .map(tatraRowSignature)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const payload = JSON.stringify({
    company_id: companyId,
    tatra_rows: multiset,
  });
  return createHash("sha256").update(payload, "utf8").digest("hex");
}
