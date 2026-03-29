import { SESSION_STORAGE_KEYS } from "@/lib/api/session-keys";

const MAX_IDS = 40;

function readIds(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEYS.ingestJobIdsFallback);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((x): x is string => typeof x === "string");
  } catch {
    return [];
  }
}

export function readFallbackIngestJobIds(): string[] {
  return readIds();
}

export function rememberIngestJobId(jobId: string) {
  if (typeof window === "undefined") return;
  try {
    const ids = readIds();
    if (!ids.includes(jobId)) ids.unshift(jobId);
    localStorage.setItem(
      SESSION_STORAGE_KEYS.ingestJobIdsFallback,
      JSON.stringify(ids.slice(0, MAX_IDS)),
    );
  } catch {
    /* quota */
  }
}
