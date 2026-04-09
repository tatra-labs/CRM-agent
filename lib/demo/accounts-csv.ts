import type { AccountRow } from "@/lib/types/api";

function csvCell(value: string): string {
  if (/[",\n\r]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

const HEADERS = [
  "id",
  "company_name",
  "account_name",
  "owner",
  "rank",
  "last_activity",
  "state",
  "segment",
  "category",
  "territory",
  "ingest_job_id",
  "source_filename",
  "created_at",
  "updated_at",
  "extensions_json",
  "field_metadata_snapshot_json",
] as const;

/**
 * Client-side CSV for the current accounts page (`plan/frontend_plan.md` §4.3).
 */
export function accountsToCsv(rows: AccountRow[]): string {
  const lines = [HEADERS.join(",")];
  for (const row of rows) {
    const ext =
      row.extensions !== undefined
        ? JSON.stringify(row.extensions)
        : "";
    const snap =
      row.field_metadata_snapshot !== undefined
        ? JSON.stringify(row.field_metadata_snapshot)
        : "";
    const vals = [
      row.id,
      row.company_name ?? "",
      row.account_name,
      row.owner ?? "",
      row.rank ?? "",
      row.last_activity ?? "",
      row.state ?? "",
      row.segment ?? "",
      row.category ?? "",
      row.territory ?? "",
      row.ingest_job_id ?? "",
      row.source_filename ?? "",
      row.created_at ?? "",
      row.updated_at ?? "",
      ext,
      snap,
    ];
    lines.push(vals.map((v) => csvCell(String(v))).join(","));
  }
  return lines.join("\r\n");
}

export function downloadCsv(filename: string, content: string) {
  const blob = new Blob([content], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
