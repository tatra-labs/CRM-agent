import { createHash } from "node:crypto";

import {
  computeMatchKey,
  type MappedAccountRow,
} from "@/lib/server/ingest-csv";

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

/** One mapped CSV row — same hash as multiset of one element (ingest row dedupe). */
export function fingerprintCanonicalTatraSingleRow(
  companyId: string,
  row: MappedAccountRow,
): string {
  return fingerprintCanonicalTatraIngest(companyId, [row]);
}

export type PersistedAccountRowForFingerprint = {
  account_name: string;
  display_account_name: string | null;
  match_key: string | null;
  owner: string | null;
  rank: string | null;
  engagement_temperature: string | null;
  last_activity: unknown;
  state: string | null;
  segment: string | null;
  category: string | null;
  territory: string | null;
  extensions: unknown;
};

/**
 * Same multiset hash as upload-time canonical dedupe, built from `accounts` table rows
 * (for jobs missing `canonical_fingerprint` / `content_sha256`).
 */
export function fingerprintFromPersistedAccounts(
  companyId: string,
  rows: PersistedAccountRowForFingerprint[],
): string {
  const mapped: MappedAccountRow[] = rows.map((r, i) => {
    const ext =
      r.extensions &&
      typeof r.extensions === "object" &&
      !Array.isArray(r.extensions)
        ? (r.extensions as Record<string, unknown>)
        : {};
    let last: string | null = null;
    if (r.last_activity instanceof Date) {
      last = r.last_activity.toISOString().slice(0, 10);
    } else if (typeof r.last_activity === "string") {
      last = r.last_activity.slice(0, 10);
    } else if (r.last_activity != null) {
      last = String(r.last_activity).slice(0, 10);
    }
    return {
      sourceRowNumber: i + 2,
      account_name: r.account_name,
      display_account_name: r.display_account_name ?? r.account_name,
      match_key:
        r.match_key && String(r.match_key).trim()
          ? String(r.match_key)
          : computeMatchKey(r.account_name),
      owner: r.owner,
      rank: r.rank,
      engagement_temperature: r.engagement_temperature,
      last_activity: last,
      state: r.state,
      segment: r.segment,
      category: r.category,
      territory: r.territory,
      extensions: ext,
    };
  });
  return fingerprintCanonicalTatraIngest(companyId, mapped);
}

/** Normalizes a Postgres `accounts` row for `fingerprintFromPersistedAccounts`. */
export function accountPgRowToPersisted(
  r: Record<string, unknown>,
): PersistedAccountRowForFingerprint {
  return {
    account_name: String(r.account_name ?? ""),
    display_account_name:
      r.display_account_name == null ? null : String(r.display_account_name),
    match_key: r.match_key == null ? null : String(r.match_key),
    owner: r.owner == null ? null : String(r.owner),
    rank: r.rank == null ? null : String(r.rank),
    engagement_temperature:
      r.engagement_temperature == null
        ? null
        : String(r.engagement_temperature),
    last_activity: r.last_activity ?? null,
    state: r.state == null ? null : String(r.state),
    segment: r.segment == null ? null : String(r.segment),
    category: r.category == null ? null : String(r.category),
    territory: r.territory == null ? null : String(r.territory),
    extensions: r.extensions ?? {},
  };
}
