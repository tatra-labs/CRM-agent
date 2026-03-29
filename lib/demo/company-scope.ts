import type { CompanyId } from "@/lib/types/api";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isCompanyId(value: unknown): value is CompanyId {
  return typeof value === "string" && UUID_RE.test(value);
}

/** Dedupe + stable sort for compare / storage. */
export function normalizeScope(ids: CompanyId[]): CompanyId[] {
  return [...new Set(ids.filter(isCompanyId))].sort();
}

export function scopesEqual(a: CompanyId[], b: CompanyId[]): boolean {
  const x = normalizeScope(a);
  const y = normalizeScope(b);
  return x.length === y.length && x.every((v, i) => v === y[i]);
}

/** Serialize for `GET /api/accounts?company_ids=` query param. */
export function scopeToQueryParam(ids: CompanyId[]): string {
  return normalizeScope(ids).join(",");
}

export function labelForCompanyId(
  id: CompanyId,
  records: { id: string; name: string }[],
): string {
  const row = records.find((r) => r.id === id);
  return row ? row.name : id.slice(0, 8) + "…";
}
