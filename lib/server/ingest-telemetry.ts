/**
 * Ingest observability: stage timings, confidence summaries, safe logging (Phase 6).
 */

import { getIngestLogRedactRowSamples, getIngestTelemetryVerbose } from "@/lib/env";
import type { IngestAnalyzerResult } from "@/lib/server/ingest-analyzer";

export type IngestTelemetrySnapshot = {
  run_started_at: string;
  stages_ms: Record<string, number>;
  total_ms?: number;
  source_rows?: number;
  mapped_rows?: number;
  rows_in_duplicate_groups?: number;
  confidence_summary?: IngestConfidenceSummary;
  warnings_by_category?: Record<string, number>;
  failure_stage?: string;
  failure_category?: IngestFailureCategory;
  last_error_code?: string;
};

export type IngestConfidenceSummary = {
  threshold: number;
  mapped_columns: number;
  min_score: number;
  max_score: number;
  avg_score: number;
  below_threshold_count: number;
};

export type IngestFailureCategory =
  | "storage"
  | "parse"
  | "mapping"
  | "relational"
  | "graph"
  | "review"
  | "config"
  | "unknown";

/** Wall-clock segments between `tick()` calls; first tick closes the implicit "startup" segment. */
export class IngestStageTimer {
  private readonly runStart = Date.now();
  private segmentStart = Date.now();
  readonly stages_ms: Record<string, number> = {};

  tick(stageKey: string): void {
    const now = Date.now();
    this.stages_ms[stageKey] = now - this.segmentStart;
    this.segmentStart = now;
  }

  totalMs(): number {
    return Date.now() - this.runStart;
  }
}

export function buildConfidenceSummary(
  analyzer: IngestAnalyzerResult,
  threshold: number,
): IngestConfidenceSummary {
  const scores = analyzer.mappingRows
    .filter((r) => r.target_kind === "tatra" && r.tatra_field)
    .map((r) => r.score_combined);
  if (scores.length === 0) {
    return {
      threshold,
      mapped_columns: 0,
      min_score: 0,
      max_score: 0,
      avg_score: 0,
      below_threshold_count: 0,
    };
  }
  const minScore = Math.min(...scores);
  const maxScore = Math.max(...scores);
  const avgScore = scores.reduce((a, b) => a + b, 0) / scores.length;
  const below = scores.filter((s) => s < threshold).length;
  return {
    threshold,
    mapped_columns: scores.length,
    min_score: Number(minScore.toFixed(4)),
    max_score: Number(maxScore.toFixed(4)),
    avg_score: Number(avgScore.toFixed(4)),
    below_threshold_count: below,
  };
}

export function categorizeIngestWarnings(warnings: unknown[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const w of warnings) {
    const msg =
      typeof w === "object" && w !== null && "message" in w
        ? String((w as { message?: unknown }).message ?? "")
        : String(w);
    let cat: string = "other";
    if (/not configured/i.test(msg) && /neo4j/i.test(msg)) {
      cat = "optional_service_skipped";
    } else if (/neo4j|graph projection|CRM projection/i.test(msg)) {
      cat = "graph_projection";
    } else if (/cleanup|Input file|storage/i.test(msg)) {
      cat = "storage_lifecycle";
    }
    out[cat] = (out[cat] ?? 0) + 1;
  }
  return out;
}

export function errorCodeToFailureCategory(code: string): IngestFailureCategory {
  if (
    /STORAGE|FILE_READ|READ_FAILED|PATH_MISSING/i.test(code)
  ) {
    return "storage";
  }
  if (/PARSE|EMPTY_CSV/i.test(code)) {
    return "parse";
  }
  if (/NO_MAPPED|MAPPING|REVIEW|UNSUPPORTED/i.test(code)) {
    return "mapping";
  }
  if (/LOAD_FAILED/i.test(code)) {
    return "relational";
  }
  if (/COMPANY_MISSING|CONFIG/i.test(code)) {
    return "config";
  }
  if (/REVIEW_TRANSITION/i.test(code)) {
    return "review";
  }
  return "unknown";
}

const SECRET_KEY_RE =
  /(password|secret|token|authorization|api[_-]?key|bearer|credential)/i;

/** Shallow redaction for structured log payloads — strips obvious secret keys and long tokens. */
export function redactForIngestLog(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    if (value.length > 200 && /^[\w+/=-]+$/.test(value.slice(0, 50))) {
      return "[REDACTED_STRING]";
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((v) => redactForIngestLog(v));
  }
  if (typeof value === "object") {
    const o = value as Record<string, unknown>;
    const next: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(o)) {
      if (SECRET_KEY_RE.test(k)) {
        next[k] = "[REDACTED]";
      } else {
        next[k] = redactForIngestLog(v);
      }
    }
    return next;
  }
  return value;
}

/** Redact CSV sample row values for logs when INGEST_LOG_REDACT_ROW_SAMPLES is enabled. */
export function redactSampleRows(
  rows: Record<string, string>[] | undefined,
): Record<string, string>[] | undefined {
  if (!rows || !getIngestLogRedactRowSamples()) return rows;
  return rows.map((row) => {
    const out: Record<string, string> = {};
    for (const [k] of Object.entries(row)) {
      out[k] = "[REDACTED]";
    }
    return out;
  });
}

export type IngestLogLevel = "info" | "warn" | "error";

/**
 * Structured single-line JSON for log drains (no secrets — use redactForIngestLog on payloads).
 */
export function ingestLogEvent(
  level: IngestLogLevel,
  event: string,
  fields: Record<string, unknown>,
): void {
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    component: "ingest",
    level,
    event,
    ...fields,
  });
  if (level === "error") {
    console.error(line);
  } else if (level === "warn") {
    console.warn(line);
  } else {
    console.info(line);
  }
}

/** When verbose is false, strip heavy optional fields from telemetry exposed on status API. */
export function sanitizeTelemetryForStatus(
  telemetry: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  if (!telemetry) return undefined;
  if (getIngestTelemetryVerbose()) {
    return { ...telemetry };
  }
  const {
    run_started_at,
    stages_ms,
    total_ms,
    source_rows,
    mapped_rows,
    rows_in_duplicate_groups,
    confidence_summary,
    warnings_by_category,
    failure_stage,
    failure_category,
    last_error_code,
  } = telemetry;
  return {
    ...(run_started_at !== undefined ? { run_started_at } : {}),
    ...(stages_ms !== undefined ? { stages_ms } : {}),
    ...(total_ms !== undefined ? { total_ms } : {}),
    ...(source_rows !== undefined ? { source_rows } : {}),
    ...(mapped_rows !== undefined ? { mapped_rows } : {}),
    ...(rows_in_duplicate_groups !== undefined
      ? { rows_in_duplicate_groups }
      : {}),
    ...(confidence_summary !== undefined ? { confidence_summary } : {}),
    ...(warnings_by_category !== undefined ? { warnings_by_category } : {}),
    ...(failure_stage !== undefined ? { failure_stage } : {}),
    ...(failure_category !== undefined ? { failure_category } : {}),
    ...(last_error_code !== undefined ? { last_error_code } : {}),
  };
}

export function duplicateRowsInBatchCount(
  dupMeta: Array<{ duplicate_group_id: string | null }>,
): number {
  return dupMeta.filter((d) => d.duplicate_group_id != null).length;
}
