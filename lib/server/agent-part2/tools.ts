import type { CompanyId } from "@/lib/types/api";

import type { TcrcAddPayload, ToolCallSummary, TcrcResultId } from "@/lib/server/agent-part2/types";

/**
 * Part 2 tool adapter contracts. Executors must enforce `sessionCompanyScope` server-side.
 * No imports from `agent-part3/`.
 */

export type SqlReadOnlyToolResult = {
  rows: Record<string, unknown>[];
  rowCount: number;
  elapsedMs: number;
  summary?: ToolCallSummary;
  error?: string;
};

export type CypherReadOnlyToolResult = {
  records: Record<string, unknown>[];
  rowCount: number;
  elapsedMs: number;
  summary?: ToolCallSummary;
  error?: string;
};

export type InternetSearchToolResult = {
  query: string;
  snippets: Array<{ title: string; url: string; snippet: string }>;
};

export type TcrcListOpRow = {
  opId: string;
  op: "filter" | "project" | "union" | "aggregate";
  inputResultIds: string[];
  outputResultId: string;
  createdAt: string;
};

export type TcrcScopeError = {
  code: "EMPTY_COMPANY_SCOPE";
  message: string;
};

export interface AgentToolAdaptersPart2 {
  executeSqlReadOnly(input: {
    query: string;
    timeoutMs: number;
    rowLimit: number;
    sessionCompanyScope: CompanyId[];
  }): Promise<SqlReadOnlyToolResult | TcrcScopeError>;

  executeCypherReadOnly(input: {
    query: string;
    timeoutMs: number;
    rowLimit: number;
    sessionCompanyScope: CompanyId[];
  }): Promise<CypherReadOnlyToolResult | TcrcScopeError>;

  internetSearch(input: {
    query: string;
    budget: { maxCalls: number; maxResults: number };
  }): Promise<InternetSearchToolResult>;

  tcrcAdd(payload: TcrcAddPayload): Promise<{ resultId: TcrcResultId }>;
  tcrcGet(resultId: TcrcResultId): Promise<unknown | null>;
  tcrcListOps(sessionId: string): Promise<TcrcListOpRow[]>;
}

export function emptyCompanyScopeErrorPart2(): TcrcScopeError {
  return {
    code: "EMPTY_COMPANY_SCOPE",
    message:
      "No accessible companies in session scope. Select at least one company before querying SQL/Cypher.",
  };
}
