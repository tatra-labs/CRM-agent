import type { Pool } from "pg";
import neo4j from "neo4j-driver";

import { isGraphBranchEnabled } from "@/lib/env";
import { getNeo4jDatabaseName, getOptionalNeo4jDriver } from "@/lib/server/neo4j";
import { tavilySearch } from "@/lib/server/tavily";
import type { TcrcAddPayload, TcrcResultId } from "@/lib/server/agent-part3/types";
import { buildScopedSqlQuery } from "@/lib/server/agent-part3/sql-scope";
import type { TcrcServicePart3 } from "@/lib/server/agent-part3/tcrc-service";
import type {
  AgentToolAdaptersPart3,
  CypherReadOnlyToolResult,
  SqlReadOnlyToolResult,
  TcrcScopeError,
} from "@/lib/server/agent-part3/tools";
import { emptyCompanyScopeErrorPart3 } from "@/lib/server/agent-part3/tools";

export type Part3ToolCallLogEntry = {
  tool: string;
  detail: string;
  at: string;
};

export type Part3ToolFailurePayload = {
  toolName: string;
  failureStage: string;
  errorMessage: string;
  payloadDigest: Record<string, unknown>;
};

export type CreatePart3ToolAdaptersInput = {
  pool: Pool | null;
  tcrc: TcrcServicePart3;
  /** Chat session id for TCRC payload `session_id`. */
  chatSessionId: string;
  /** Current turn id for TCRC linkage. */
  turnId: string;
  onToolCall?: (entry: Part3ToolCallLogEntry) => void;
  /** Phase 10: failed tool executions (no raw row payloads). */
  onToolFailure?: (payload: Part3ToolFailurePayload) => void | Promise<void>;
};

async function emitToolFailure(
  onToolFailure: CreatePart3ToolAdaptersInput["onToolFailure"],
  payload: Part3ToolFailurePayload,
): Promise<void> {
  await onToolFailure?.(payload);
}

function log(
  onToolCall: CreatePart3ToolAdaptersInput["onToolCall"],
  tool: string,
  detail: string,
) {
  onToolCall?.({ tool, detail, at: new Date().toISOString() });
}

function mapPgRows(rows: Record<string, unknown>[]): Record<string, unknown>[] {
  return rows.map((r) => ({ ...r }));
}

/**
 * Postgres + Neo4j + Tavily + persisted TCRC (Part 3).
 */
export function createPart3ToolAdapters(
  input: CreatePart3ToolAdaptersInput,
): AgentToolAdaptersPart3 {
  const { pool, tcrc, chatSessionId, turnId, onToolCall, onToolFailure } = input;

  return {
    async executeSqlReadOnly(args): Promise<SqlReadOnlyToolResult | TcrcScopeError> {
      if (args.sessionCompanyScope.length === 0) {
        return emptyCompanyScopeErrorPart3();
      }
      if (!pool) {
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
        return { rows, rowCount, elapsedMs };
      } catch (error) {
        try {
          await client.query("ROLLBACK");
        } catch {
          /* ignore */
        }
        const message = error instanceof Error ? error.message : String(error);
        log(onToolCall, "execute_sql_read_only_error", message);
        await emitToolFailure(onToolFailure, {
          toolName: "execute_sql_read_only",
          failureStage: "postgres_execute",
          errorMessage: message,
          payloadDigest: { sql_fingerprint: text.slice(0, 500) },
        });
        return {
          rows: [],
          rowCount: 0,
          elapsedMs: Date.now() - started,
          error: message,
        };
      } finally {
        client.release();
      }
    },

    async executeCypherReadOnly(args): Promise<CypherReadOnlyToolResult | TcrcScopeError> {
      if (args.sessionCompanyScope.length === 0) {
        return emptyCompanyScopeErrorPart3();
      }
      if (!isGraphBranchEnabled()) {
        return {
          records: [],
          rowCount: 0,
          elapsedMs: 0,
          error: "Graph branch disabled (set GRAPH_BRANCH_ENABLED=true to enable Cypher).",
        };
      }
      const driver = getOptionalNeo4jDriver();
      if (!driver) {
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
          const err =
            "Cypher must bind session scope using parameter $scope (list of company UUID strings).";
          await emitToolFailure(onToolFailure, {
            toolName: "execute_cypher_read_only",
            failureStage: "cypher_validate",
            errorMessage: err,
            payloadDigest: { query_preview: args.query.slice(0, 500) },
          });
          return {
            records: [],
            rowCount: 0,
            elapsedMs: Date.now() - started,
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
        return { records, rowCount, elapsedMs };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        log(onToolCall, "execute_cypher_read_only_error", message);
        await emitToolFailure(onToolFailure, {
          toolName: "execute_cypher_read_only",
          failureStage: "neo4j_execute",
          errorMessage: message,
          payloadDigest: { query_preview: args.query.slice(0, 500) },
        });
        return {
          records: [],
          rowCount: 0,
          elapsedMs: Date.now() - started,
          error: message,
        };
      } finally {
        await session.close();
      }
    },

    async internetSearch(args) {
      const r = await tavilySearch({
        query: args.query,
        maxResults: args.budget.maxResults,
      });
      log(onToolCall, "internet_search", args.query);
      return r;
    },

    async tcrcAdd(payload: TcrcAddPayload): Promise<{ resultId: TcrcResultId }> {
      const id = await tcrc.addToolResult({
        turnId: payload.turn_id,
        sourceToolCallId: payload.source_tool_call_id,
        resultType: "tool_result",
        raw: payload.raw_result,
        summary: payload.summary,
        scopeCompanyIds: payload.scope_company_ids,
      });
      log(onToolCall, "tcrc_add", id);
      return { resultId: id };
    },

    async tcrcGet(resultId: TcrcResultId): Promise<unknown | null> {
      return tcrc.get(resultId);
    },

    async tcrcListOps(_sessionId: string) {
      void _sessionId;
      return [];
    },
  };
}
