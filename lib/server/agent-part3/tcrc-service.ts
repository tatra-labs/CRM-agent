import type { PoolClient } from "pg";

import type { CompanyId } from "@/lib/types/api";

import {
  getTcrcEntryById,
  insertTcrcEntry,
  insertTcrcOp,
  listRecentTcrcEntries,
} from "@/lib/server/agent-part3/repositories/agent-repository";
import { summarizeTabularResultPart3 } from "@/lib/server/agent-part3/summarize-tool-result";
import type { TcrcManagementOp } from "@/lib/server/agent-part3/types";
import { tcrcManagementOpSchema } from "@/lib/server/agent-part3/types";

function scopeKey(ids: CompanyId[]): string {
  return [...ids].sort().join(",");
}

function readScopeFromShapeMetadata(meta: unknown): CompanyId[] | null {
  if (!meta || typeof meta !== "object") return null;
  const o = meta as Record<string, unknown>;
  const s = o.session_company_scope;
  if (!Array.isArray(s)) return null;
  return s.filter((x): x is CompanyId => typeof x === "string");
}

function rowsFromRawPayload(raw: unknown): Record<string, unknown>[] {
  if (!raw || typeof raw !== "object") return [];
  const o = raw as Record<string, unknown>;
  const fromArr = (arr: unknown): Record<string, unknown>[] => {
    if (!Array.isArray(arr)) return [];
    return arr.filter(
      (x): x is Record<string, unknown> =>
        Boolean(x) && typeof x === "object" && !Array.isArray(x),
    ) as Record<string, unknown>[];
  };
  if ("rows" in o) return fromArr(o.rows);
  if ("records" in o) return fromArr(o.records);
  return [];
}

function applyRowsOpWithInputs(
  plan: TcrcManagementOp,
  inputRowsList: Record<string, unknown>[][],
): { rows: Record<string, unknown>[]; error?: string } {
  const spec = plan.spec;
  switch (plan.op) {
    case "union": {
      const out: Record<string, unknown>[] = [];
      for (const block of inputRowsList) {
        out.push(...block);
      }
      return { rows: out };
    }
    case "filter": {
      const where =
        spec.where && typeof spec.where === "object" && !Array.isArray(spec.where)
          ? (spec.where as Record<string, unknown>)
          : null;
      if (!where) return { rows: [], error: "filter requires spec.where object" };
      const base = inputRowsList[0] ?? [];
      const rows = base.filter((row) =>
        Object.entries(where).every(([k, v]) => row[k] === v),
      );
      return { rows };
    }
    case "project": {
      const fields = spec.fields;
      if (!Array.isArray(fields) || !fields.every((f) => typeof f === "string")) {
        return { rows: [], error: "project requires spec.fields: string[]" };
      }
      const base = inputRowsList[0] ?? [];
      const rows = base.map((row) => {
        const next: Record<string, unknown> = {};
        for (const f of fields) {
          if (f in row) next[f] = row[f];
        }
        return next;
      });
      return { rows };
    }
    case "aggregate": {
      const kind = spec.kind;
      if (kind !== "count" && kind !== "sum") {
        return { rows: [], error: "aggregate requires spec.kind: count|sum" };
      }
      const base = inputRowsList[0] ?? [];
      if (kind === "count") {
        return { rows: [{ count: base.length }] };
      }
      const field = typeof spec.field === "string" ? spec.field : "";
      if (!field) return { rows: [], error: "sum requires spec.field" };
      let total = 0;
      for (const row of base) {
        const v = row[field];
        const n = typeof v === "number" ? v : Number(v);
        if (!Number.isNaN(n)) total += n;
      }
      return { rows: [{ sum: total, field }] };
    }
    default:
      return { rows: [], error: "unknown op" };
  }
}

/**
 * Persisted TCRC + lineage for Part 3 (`tool_result_cache_*` tables).
 */
export class TcrcServicePart3 {
  constructor(
    private readonly client: PoolClient,
    private readonly agentSessionId: string,
  ) {}

  async addToolResult(input: {
    turnId?: string;
    sourceToolCallId?: string;
    resultType: string;
    raw: unknown;
    summary: unknown;
    scopeCompanyIds: CompanyId[];
  }): Promise<string> {
    const { resultId } = await insertTcrcEntry(this.client, {
      agentSessionId: this.agentSessionId,
      turnId: input.turnId,
      sourceToolCallId: input.sourceToolCallId,
      resultType: input.resultType,
      rawPayload: input.raw,
      summaryPayload: input.summary,
      shapeMetadata: { session_company_scope: input.scopeCompanyIds },
    });
    return resultId;
  }

  async get(resultId: string) {
    return getTcrcEntryById(this.client, resultId);
  }

  async listRecent(limit: number) {
    return listRecentTcrcEntries(this.client, this.agentSessionId, limit);
  }

  async applyManagementFromSpec(input: {
    turnId?: string;
    scopeCompanyIds: CompanyId[];
    plan: TcrcManagementOp;
  }): Promise<{ ok: boolean; outputResultId?: string; error?: string }> {
    const parsed = tcrcManagementOpSchema.safeParse(input.plan);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.message };
    }
    const plan = parsed.data;
    const expectedScope = scopeKey(input.scopeCompanyIds);

    const resolved = [];
    for (const rid of plan.input_result_ids) {
      const row = await getTcrcEntryById(this.client, rid);
      if (!row) {
        return { ok: false, error: `Missing TCRC entry: ${rid}` };
      }
      if (row.agent_session_id !== this.agentSessionId) {
        return { ok: false, error: `Result ${rid} belongs to another agent session` };
      }
      const entryScope = readScopeFromShapeMetadata(row.shape_metadata);
      if (!entryScope || scopeKey(entryScope) !== expectedScope) {
        return {
          ok: false,
          error: `Result ${rid} scope_metadata does not match current session_company_scope`,
        };
      }
      resolved.push(row);
    }

    if (plan.op === "union" && resolved.length < 2) {
      return { ok: false, error: "union requires at least two input TCRC entries" };
    }
    if (plan.op !== "union" && resolved.length !== 1) {
      return {
        ok: false,
        error: `${plan.op} requires exactly one input TCRC entry in v1`,
      };
    }

    const inputRowsList = resolved.map((r) => rowsFromRawPayload(r.raw_payload));
    const { rows, error } = applyRowsOpWithInputs(plan, inputRowsList);
    if (error) {
      return { ok: false, error };
    }

    const intent = `tcrc_${plan.op}(${plan.input_result_ids.join(",")})`;
    const summary = summarizeTabularResultPart3({
      intent,
      rows,
      rowCount: rows.length,
      elapsedMs: 0,
    });

    const { resultId: outputResultId } = await insertTcrcEntry(this.client, {
      agentSessionId: this.agentSessionId,
      turnId: input.turnId,
      resultType: "tcrc_derived",
      rawPayload: {
        rows,
        row_count: rows.length,
        op: plan.op,
        parents: plan.input_result_ids,
      },
      summaryPayload: summary,
      shapeMetadata: { session_company_scope: input.scopeCompanyIds },
    });

    await insertTcrcOp(this.client, {
      agentSessionId: this.agentSessionId,
      turnId: input.turnId,
      opType: plan.op,
      inputResultIds: plan.input_result_ids,
      outputResultId,
      opSpec: plan.spec,
    });

    return { ok: true, outputResultId };
  }
}
