import { parse } from "csv-parse/sync";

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

export function parseCsvContent(content: string): Record<string, string>[] {
  const records = parse(content, {
    columns: true,
    skip_empty_lines: true,
    trim: true,
    relax_column_count: true,
  }) as Record<string, string>[];
  return records;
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
