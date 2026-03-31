import type { Pool } from "pg";
import neo4j from "neo4j-driver";

import type { ToolAuditPayload } from "@/lib/server/agent-tool-audit";
import type { CompanyId } from "@/lib/types/api";
import { getNeo4jDatabaseName, getOptionalNeo4jDriver } from "@/lib/server/neo4j";
import { tavilySearch } from "@/lib/server/tavily";
import type { TcrcAddPayload, TcrcResultId } from "@/lib/server/agent-part2/types";
import { buildScopedSqlQuery } from "@/lib/server/agent-part2/sql-scope";
import type { TcrcServicePart2 } from "@/lib/server/agent-part2/tcrc-service";
import type {
  AgentToolAdaptersPart2,
  CypherReadOnlyToolResult,
  SqlReadOnlyToolResult,
  TcrcScopeError,
} from "@/lib/server/agent-part2/tools";
import { emptyCompanyScopeErrorPart2 } from "@/lib/server/agent-part2/tools";

export type Part2ToolCallLogEntry = {
  tool: string;
  detail: string;
  at: string;
};

export type CreatePart2ToolAdaptersInput = {
  pool: Pool | null;
  tcrc: TcrcServicePart2;
  onToolCall?: (entry: Part2ToolCallLogEntry) => void;
  /** Persist `tool_calls` rows when `run-ask` created an `agent_sessions` row. */
  onToolAudit?: (payload: ToolAuditPayload) => void | Promise<void>;
  /** Session scope for `internet_search` audit rows (tool has no scope args). */
  sessionCompanyScopeForAudit?: CompanyId[];
};

async function auditTool(
  fn: CreatePart2ToolAdaptersInput["onToolAudit"],
  payload: ToolAuditPayload,
): Promise<void> {
  await fn?.(payload);
}

function log(
  onToolCall: CreatePart2ToolAdaptersInput["onToolCall"],
  tool: string,
  detail: string,
) {
  onToolCall?.({ tool, detail, at: new Date().toISOString() });
}

function mapPgRows(rows: Record<string, unknown>[]): Record<string, unknown>[] {
  return rows.map((r) => ({ ...r }));
}

/**
 * Part 2 tool implementations: Postgres + Neo4j + Tavily + in-memory TCRC.
 * SQL/Cypher enforce `session_company_scope` in the executor.
 */
export function createPart2ToolAdapters(
  input: CreatePart2ToolAdaptersInput,
): AgentToolAdaptersPart2 {
  const { pool, tcrc, onToolCall, onToolAudit, sessionCompanyScopeForAudit } = input;
  const internetScope = sessionCompanyScopeForAudit ?? [];

  return {
    async executeSqlReadOnly(args): Promise<SqlReadOnlyToolResult | TcrcScopeError> {
      if (args.sessionCompanyScope.length === 0) {
        return emptyCompanyScopeErrorPart2();
      }
      if (!pool) {
        const elapsedMs = 0;
        await auditTool(onToolAudit, {
          toolName: "execute_sql_read_only",
          toolInput: { query: args.query, timeoutMs: args.timeoutMs, rowLimit: args.rowLimit },
          status: "error",
          durationMs: elapsedMs,
          error: { message: "Database not configured" },
          sessionCompanyScope: args.sessionCompanyScope,
        });
        return {
          rows: [],
          rowCount: 0,
          elapsedMs: 0,
          error: "Database not configured",
        };
      }

      const started = Date.now();
      const { text } = buildScopedSqlQuery(args.query);
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(`SET LOCAL statement_timeout TO '${Math.min(args.timeoutMs, 120_000)}ms'`);
        const result = await client.query(text, [args.sessionCompanyScope]);
        await client.query("COMMIT");
        const mapped = mapPgRows(result.rows as Record<string, unknown>[]);
        const rowCount = Number(result.rowCount ?? mapped.length);
        const rows = mapped.slice(0, args.rowLimit);
        const elapsedMs = Date.now() - started;
        log(onToolCall, "execute_sql_read_only", `rows=${rowCount} elapsedMs=${elapsedMs}`);
        await auditTool(onToolAudit, {
          toolName: "execute_sql_read_only",
          toolInput: { query: args.query, timeoutMs: args.timeoutMs, rowLimit: args.rowLimit },
          toolOutputRaw: { row_count: rowCount, preview_row_count: rows.length },
          toolOutputSummary: { row_count: rowCount, elapsed_ms: elapsedMs },
          status: "ok",
          durationMs: elapsedMs,
          sessionCompanyScope: args.sessionCompanyScope,
        });
        return { rows, rowCount, elapsedMs };
      } catch (error) {
        try {
          await client.query("ROLLBACK");
        } catch {
          /* ignore */
        }
        const message = error instanceof Error ? error.message : String(error);
        log(onToolCall, "execute_sql_read_only_error", message);
        const elapsedMs = Date.now() - started;
        await auditTool(onToolAudit, {
          toolName: "execute_sql_read_only",
          toolInput: { query: args.query, timeoutMs: args.timeoutMs, rowLimit: args.rowLimit },
          status: "error",
          durationMs: elapsedMs,
          error: { message },
          sessionCompanyScope: args.sessionCompanyScope,
        });
        return {
          rows: [],
          rowCount: 0,
          elapsedMs,
          error: message,
        };
      } finally {
        client.release();
      }
    },

    async executeCypherReadOnly(args): Promise<CypherReadOnlyToolResult | TcrcScopeError> {
      if (args.sessionCompanyScope.length === 0) {
        return emptyCompanyScopeErrorPart2();
      }
      const driver = getOptionalNeo4jDriver();
      if (!driver) {
        await auditTool(onToolAudit, {
          toolName: "execute_cypher_read_only",
          toolInput: { query: args.query, timeoutMs: args.timeoutMs, rowLimit: args.rowLimit },
          status: "error",
          durationMs: 0,
          error: { message: "Neo4j not configured" },
          sessionCompanyScope: args.sessionCompanyScope,
        });
        return {
          records: [],
          rowCount: 0,
          elapsedMs: 0,
          error: "Neo4j not configured",
        };
      }

      const started = Date.now();
      const session = driver.session({
        database: getNeo4jDatabaseName(),
      });
      try {
        if (!args.query.includes("$scope")) {
          const elapsedMs = Date.now() - started;
          const err =
            "Cypher must bind session scope using parameter $scope (list of company UUID strings).";
          await auditTool(onToolAudit, {
            toolName: "execute_cypher_read_only",
            toolInput: { query: args.query.slice(0, 500), timeoutMs: args.timeoutMs },
            status: "error",
            durationMs: elapsedMs,
            error: { message: err },
            sessionCompanyScope: args.sessionCompanyScope,
          });
          return {
            records: [],
            rowCount: 0,
            elapsedMs,
            error: err,
          };
        }
        const result = await session.run(args.query, {
          scope: args.sessionCompanyScope,
        });
        const records = result.records.slice(0, args.rowLimit).map((r) => {
          const o: Record<string, unknown> = {};
          r.forEach((value, key) => {
            o[String(key)] = neo4j.isInt(value) ? value.toNumber() : value;
          });
          return o;
        });
        const rowCount = result.records.length;
        const elapsedMs = Date.now() - started;
        log(onToolCall, "execute_cypher_read_only", `rows=${rowCount} elapsedMs=${elapsedMs}`);
        await auditTool(onToolAudit, {
          toolName: "execute_cypher_read_only",
          toolInput: { query: args.query.slice(0, 500), timeoutMs: args.timeoutMs },
          toolOutputRaw: { row_count: rowCount },
          toolOutputSummary: { row_count: rowCount, elapsed_ms: elapsedMs },
          status: "ok",
          durationMs: elapsedMs,
          sessionCompanyScope: args.sessionCompanyScope,
        });
        return { records, rowCount, elapsedMs };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        log(onToolCall, "execute_cypher_read_only_error", message);
        const elapsedMs = Date.now() - started;
        await auditTool(onToolAudit, {
          toolName: "execute_cypher_read_only",
          toolInput: { query: args.query.slice(0, 500) },
          status: "error",
          durationMs: elapsedMs,
          error: { message },
          sessionCompanyScope: args.sessionCompanyScope,
        });
        return {
          records: [],
          rowCount: 0,
          elapsedMs,
          error: message,
        };
      } finally {
        await session.close();
      }
    },

    async internetSearch(args) {
      const started = Date.now();
      const r = await tavilySearch({
        query: args.query,
        maxResults: args.budget.maxResults,
      });
      const elapsedMs = Date.now() - started;
      log(onToolCall, "internet_search", args.query);
      await auditTool(onToolAudit, {
        toolName: "internet_search",
        toolInput: { query: args.query, budget: args.budget },
        toolOutputRaw: { snippet_count: r.snippets.length },
        toolOutputSummary: { snippet_count: r.snippets.length, elapsed_ms: elapsedMs },
        status: "ok",
        durationMs: elapsedMs,
        sessionCompanyScope: internetScope,
      });
      return r;
    },

    async tcrcAdd(payload: TcrcAddPayload): Promise<{ resultId: TcrcResultId }> {
      const started = Date.now();
      const id = tcrc.add(payload);
      const elapsedMs = Date.now() - started;
      log(onToolCall, "tcrc_add", id);
      await auditTool(onToolAudit, {
        toolName: "tcrc_add",
        toolInput: { turn_id: payload.turn_id, result_type: "tool_result" },
        toolOutputRaw: { result_id: id },
        toolOutputSummary: payload.summary,
        status: "ok",
        durationMs: elapsedMs,
        sessionCompanyScope: payload.scope_company_ids,
      });
      return { resultId: id };
    },

    async tcrcGet(resultId: TcrcResultId): Promise<unknown | null> {
      return tcrc.get(resultId);
    },

    async tcrcListOps(sessionId: string) {
      return tcrc.listOps(sessionId);
    },
  };
}
