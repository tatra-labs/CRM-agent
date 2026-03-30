import { parse } from "csv-parse/sync";

import { getIngestCsvParserMode, type IngestCsvParserMode } from "@/lib/env";

export type CsvProfile = "company_a" | "company_b" | "unknown";

export function computeMatchKey(accountName: string): string {
  return accountName
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseUsDate(raw: string): string | null {
  const t = raw.trim();
  if (!t) return null;
  const m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  const mm = m[1]!.padStart(2, "0");
  const dd = m[2]!.padStart(2, "0");
  const yyyy = m[3]!;
  return `${yyyy}-${mm}-${dd}`;
}

export function normalizeState(raw: string): string | null {
  const t = raw.trim();
  if (!t || /^n\/a$/i.test(t) || /^na$/i.test(t)) return null;
  const u = t.toUpperCase();
  if (u.length === 2) return u;
  return t.length <= 3 ? u : t;
}

export function detectProfile(headerKeys: string[]): CsvProfile {
  const h = new Set(headerKeys.map((x) => x.trim().toLowerCase()));
  if (h.has("account name") && h.has("account rank")) return "company_a";
  if (h.has("company_name") && h.has("acct_tier")) return "company_b";
  return "unknown";
}

/** Parses full CSV text in memory (sync). Used by both parser modes until streaming-from-storage exists. */
export function parseCsvContentSync(content: string): Record<string, string>[] {
  const records = parse(content, {
    columns: true,
    skip_empty_lines: true,
    trim: true,
    relax_column_count: true,
  }) as Record<string, string>[];
  return records;
}

/**
 * Parses CSV using `INGEST_CSV_PARSER_MODE`. `stream` currently aliases the sync path
 * (same memory envelope); flag exists for rollout and future chunked reads.
 */
export function parseCsvContent(content: string): Record<string, string>[] {
  return parseCsvContentWithMode(content, getIngestCsvParserMode());
}

/** Test hook: explicit parser mode without reading `process.env`. */
export function parseCsvContentWithMode(
  content: string,
  mode: IngestCsvParserMode,
): Record<string, string>[] {
  if (mode === "stream") {
    return parseCsvContentSync(content);
  }
  return parseCsvContentSync(content);
}

export type MappedAccountRow = {
  sourceRowNumber: number;
  account_name: string;
  display_account_name: string;
  match_key: string;
  owner: string | null;
  rank: string | null;
  engagement_temperature: string | null;
  last_activity: string | null;
  state: string | null;
  segment: string | null;
  category: string | null;
  territory: string | null;
  extensions: Record<string, unknown>;
};

/** Canonical Tatra columns mappable from arbitrary CSV headers (`plan/backend_plan.md` §7.1). */
export const TATRA_COLUMN_FIELDS = [
  "account_name",
  "owner",
  "rank",
  "engagement_temperature",
  "last_activity",
  "state",
  "segment",
  "category",
  "territory",
] as const;

export type TatraColumnField = (typeof TATRA_COLUMN_FIELDS)[number];

/**
 * Human-approved mapping from PATCH `/api/ingest/:job_id/review` (`doc/backend-design.md` §4.3).
 * - `preset`: use built-in Company A / B column names even when auto-detect failed.
 * - `columns`: map canonical field → exact CSV header string for custom files.
 */
export type ApprovedIngestMapping =
  | { type: "preset"; preset: "company_a" | "company_b" }
  | {
      type: "columns";
      tatra: Partial<Record<TatraColumnField, string>>;
      extensions?: Record<string, string>;
    };

export function parseApprovedIngestMapping(
  raw: unknown,
): ApprovedIngestMapping | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;

  if (o.preset === "company_a" || o.preset === "company_b") {
    return { type: "preset", preset: o.preset };
  }

  const cols = o.columns;
  if (!cols || typeof cols !== "object") return null;

  const tatra: Partial<Record<TatraColumnField, string>> = {};
  for (const k of TATRA_COLUMN_FIELDS) {
    const v = (cols as Record<string, unknown>)[k];
    if (typeof v === "string" && v.trim()) tatra[k] = v.trim();
  }
  if (!tatra.account_name) return null;

  const extensions: Record<string, string> = {};
  if (o.extensions && typeof o.extensions === "object") {
    for (const [ek, ev] of Object.entries(
      o.extensions as Record<string, unknown>,
    )) {
      if (typeof ev === "string" && ev.trim()) extensions[ek] = ev.trim();
    }
  }

  return {
    type: "columns",
    tatra,
    extensions:
      Object.keys(extensions).length > 0 ? extensions : undefined,
  };
}

export function mapRowsFromColumnMap(
  records: Record<string, string>[],
  tatra: Partial<Record<TatraColumnField, string>>,
  extensions: Record<string, string> | undefined,
): MappedAccountRow[] {
  const out: MappedAccountRow[] = [];
  const accHeader = tatra.account_name;
  if (!accHeader) return out;

  for (let i = 0; i < records.length; i++) {
    const row = records[i]!;
    const accountName = row[accHeader]?.trim();
    if (!accountName) continue;

    const ext: Record<string, unknown> = {};
    if (extensions) {
      for (const [key, header] of Object.entries(extensions)) {
        const t = row[header]?.trim();
        if (t) ext[key] = t;
      }
    }

    const pick = (field: TatraColumnField): string | null => {
      const h = tatra[field];
      if (!h) return null;
      const t = row[h]?.trim();
      return t || null;
    };

    const lastRaw = pick("last_activity");
    const lastActivity = lastRaw ? parseUsDate(lastRaw) : null;
    const stateRaw = pick("state");

    out.push({
      sourceRowNumber: i + 2,
      account_name: accountName,
      display_account_name: accountName,
      match_key: computeMatchKey(accountName),
      owner: pick("owner"),
      rank: pick("rank"),
      engagement_temperature: pick("engagement_temperature"),
      last_activity: lastActivity,
      state: stateRaw ? normalizeState(stateRaw) : null,
      segment: pick("segment"),
      category: pick("category"),
      territory: pick("territory"),
      extensions: ext,
    });
  }
  return out;
}

export function mapCompanyARow(
  row: Record<string, string>,
  rowIndex: number,
): MappedAccountRow | null {
  const accountName = row["Account Name"]?.trim();
  if (!accountName) return null;

  const rank = row["Account Rank"]?.trim() || null;
  const rating = row["Rating"]?.trim() || null;

  return {
    sourceRowNumber: rowIndex + 2,
    account_name: accountName,
    display_account_name: accountName,
    match_key: computeMatchKey(accountName),
    owner: row["Account Owner"]?.trim() || null,
    rank,
    engagement_temperature: rating,
    last_activity: parseUsDate(row["Last Activity"] ?? ""),
    state: normalizeState(row["State"] ?? ""),
    segment: row["Segment"]?.trim() || null,
    category: row["Category"]?.trim() || null,
    territory: row["Region"]?.trim() || null,
    extensions: {},
  };
}

export function mapCompanyBRow(
  row: Record<string, string>,
  rowIndex: number,
): MappedAccountRow | null {
  const accountName = row["company_name"]?.trim();
  if (!accountName) return null;

  const extensions: Record<string, unknown> = {};
  const crm = row["crm_id"]?.trim();
  const rev = row["annual_revenue_est"]?.trim();
  const lead = row["lead_source_channel"]?.trim();
  if (crm) extensions.crm_id = crm;
  if (rev) extensions.annual_revenue_est = rev;
  if (lead) extensions.lead_source_channel = lead;

  return {
    sourceRowNumber: rowIndex + 2,
    account_name: accountName,
    display_account_name: accountName,
    match_key: computeMatchKey(accountName),
    owner: row["rep_assigned"]?.trim() || null,
    rank: row["acct_tier"]?.trim() || null,
    engagement_temperature: null,
    last_activity: parseUsDate(row["last_touch_date"] ?? ""),
    state: normalizeState(row["region_state"] ?? ""),
    segment: row["market_segment"]?.trim() || null,
    category: row["vertical"]?.trim() || null,
    territory: row["sales_territory"]?.trim() || null,
    extensions,
  };
}

/** Company A / B preset shapes only (`detectProfile`); used by worker and upload dedupe. */
export function mapPresetProfileToRows(
  profile: "company_a" | "company_b",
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
  for (let i = 0; i < records.length; i++) {
    const m = mapCompanyBRow(records[i]!, i);
    if (m) out.push(m);
  }
  return out;
}
