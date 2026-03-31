import type { ToolCallSummary } from "@/lib/server/agent-part2/types";

function takeHighlights(rows: Record<string, unknown>[], max = 5): string[] {
  return rows.slice(0, max).map((row) => {
    const keys = Object.keys(row).slice(0, 6);
    const parts = keys.map((k) => `${k}=${String(row[k])}`);
    return parts.join(", ");
  });
}

/**
 * Deterministic tabular summary for TCRC / tool_call_summary (fast path; LLM narrative optional later).
 */
export function summarizeTabularResult(input: {
  intent: string;
  rows: Record<string, unknown>[];
  rowCount: number;
  elapsedMs: number;
  error?: string;
}): ToolCallSummary {
  const limitations: string[] = [];
  if (input.error) {
    limitations.push(input.error);
  }
  if (input.rowCount > input.rows.length) {
    limitations.push(`preview shows ${input.rows.length} of ${input.rowCount} rows`);
  }

  return {
    intent: input.intent,
    stats: {
      row_count: input.rowCount,
      elapsed_ms: input.elapsedMs,
    },
    highlights: takeHighlights(input.rows),
    limitations,
  };
}
