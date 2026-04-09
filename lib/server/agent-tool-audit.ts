import type { CompanyId } from "@/lib/types/api";

/**
 * Cross-cutting tool audit payload for `tool_calls` rows (Part 2 / Part 3 adapters).
 * Not agent-orchestration — shared DB audit shape only.
 */
export type ToolAuditPayload = {
  toolName: string;
  toolInput: unknown;
  toolOutputRaw?: unknown;
  toolOutputSummary?: unknown;
  status: "ok" | "error";
  durationMs: number;
  error?: unknown;
  sessionCompanyScope: CompanyId[];
};
