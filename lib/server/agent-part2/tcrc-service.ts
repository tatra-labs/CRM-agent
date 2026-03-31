import { randomBytes, randomUUID } from "node:crypto";

import type { CompanyId } from "@/lib/types/api";

import { summarizeTabularResult } from "@/lib/server/agent-part2/summarize-tool-result";
import type {
  TcrcAddPayload,
  TcrcManagementOp,
  TcrcResultId,
  ToolCallSummary,
} from "@/lib/server/agent-part2/types";
import { tcrcManagementOpSchema } from "@/lib/server/agent-part2/types";

import type { TcrcListOpRow } from "@/lib/server/agent-part2/tools";

type StoredEntryPart2 = {
  id: TcrcResultId;
  sessionId: string;
  turnId: string;
  raw: unknown;
  summary: ToolCallSummary;
  scopeCompanyIds: CompanyId[];
  createdAtMs: number;
  ttlExpiresAtMs?: number;
  sourceToolCallId?: string;
  resultType: "tool_result" | "tcrc_derived";
};

function scopeKey(ids: CompanyId[]): string {
  return [...ids].sort().join(",");
}

function isExpired(entry: StoredEntryPart2, nowMs: number): boolean {
  return (
    entry.ttlExpiresAtMs !== undefined && entry.ttlExpiresAtMs <= nowMs
  );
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

export type TcrcServicePart2Options = {
  /** Evict entries after this many ms (optional). */
  defaultTtlMs?: number;
};

/**
 * In-request TCRC for Part 2: add/get/listRecent, TTL, management ops with lineage.
 */
export class TcrcServicePart2 {
  private readonly entries = new Map<TcrcResultId, StoredEntryPart2>();
  private readonly opsBySession = new Map<string, TcrcListOpRow[]>();
  private readonly options: TcrcServicePart2Options;

  constructor(options?: TcrcServicePart2Options) {
    this.options = options ?? {};
  }

  private makeId(): TcrcResultId {
    const suffix = randomBytes(6).toString("hex");
    return `R${suffix}` as TcrcResultId;
  }

  add(payload: TcrcAddPayload): TcrcResultId {
    const id = this.makeId();
    const now = Date.now();
    const ttlMs = this.options.defaultTtlMs;
    this.entries.set(id, {
      id,
      sessionId: payload.session_id,
      turnId: payload.turn_id,
      raw: payload.raw_result,
      summary: payload.summary,
      scopeCompanyIds: payload.scope_company_ids,
      createdAtMs: now,
      ttlExpiresAtMs: ttlMs !== undefined ? now + ttlMs : undefined,
      sourceToolCallId: payload.source_tool_call_id,
      resultType: "tool_result",
    });
    this.opsBySession.set(payload.session_id, this.opsBySession.get(payload.session_id) ?? []);
    return id;
  }

  get(resultId: TcrcResultId): unknown | null {
    const now = Date.now();
    const e = this.entries.get(resultId);
    if (!e || isExpired(e, now)) return null;
    return {
      raw: e.raw,
      summary: e.summary,
      scope_company_ids: e.scopeCompanyIds,
      session_id: e.sessionId,
      turn_id: e.turnId,
      source_tool_call_id: e.sourceToolCallId,
      result_type: e.resultType,
    };
  }

  listRecent(sessionId: string, limit: number): StoredEntryPart2[] {
    const now = Date.now();
    const list = [...this.entries.values()].filter(
      (e) => e.sessionId === sessionId && !isExpired(e, now),
    );
    list.sort((a, b) => b.createdAtMs - a.createdAtMs);
    return list.slice(0, Math.max(1, limit));
  }

  listOps(sessionId: string): TcrcListOpRow[] {
    return [...(this.opsBySession.get(sessionId) ?? [])];
  }

  /**
   * Deterministic TCRC management: validates scope alignment, writes derived row + lineage.
   */
  applyManagementFromSpec(input: {
    sessionId: string;
    turnId: string;
    scopeCompanyIds: CompanyId[];
    plan: TcrcManagementOp;
  }): { ok: boolean; outputResultId?: TcrcResultId; error?: string } {
    const parsed = tcrcManagementOpSchema.safeParse(input.plan);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.message };
    }
    const plan = parsed.data;
    const now = Date.now();
    const expectedScope = scopeKey(input.scopeCompanyIds);

    const resolved: StoredEntryPart2[] = [];
    for (const rid of plan.input_result_ids) {
      const e = this.entries.get(rid);
      if (!e || isExpired(e, now)) {
        return { ok: false, error: `Missing or expired TCRC entry: ${rid}` };
      }
      if (e.sessionId !== input.sessionId) {
        return { ok: false, error: `Result ${rid} belongs to another session` };
      }
      if (scopeKey(e.scopeCompanyIds) !== expectedScope) {
        return {
          ok: false,
          error: `Result ${rid} was produced under a different session_company_scope`,
        };
      }
      resolved.push(e);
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

    const inputRowsList = resolved.map((e) => rowsFromRawPayload(e.raw));
    const { rows, error } = applyRowsOpWithInputs(plan, inputRowsList);
    if (error) {
      return { ok: false, error };
    }

    const elapsedMs = 0;
    const intent = `tcrc_${plan.op}(${plan.input_result_ids.join(",")})`;
    const summary = summarizeTabularResult({
      intent,
      rows,
      rowCount: rows.length,
      elapsedMs,
    });

    const outId = this.makeId();
    const ttlMs = this.options.defaultTtlMs;
    this.entries.set(outId, {
      id: outId,
      sessionId: input.sessionId,
      turnId: input.turnId,
      raw: { rows, row_count: rows.length, op: plan.op, parents: plan.input_result_ids },
      summary,
      scopeCompanyIds: input.scopeCompanyIds,
      createdAtMs: now,
      ttlExpiresAtMs: ttlMs !== undefined ? now + ttlMs : undefined,
      resultType: "tcrc_derived",
    });

    const opRow: TcrcListOpRow = {
      opId: randomUUID(),
      op: plan.op,
      inputResultIds: [...plan.input_result_ids],
      outputResultId: outId,
      createdAt: new Date().toISOString(),
    };
    const list = this.opsBySession.get(input.sessionId) ?? [];
    list.push(opRow);
    this.opsBySession.set(input.sessionId, list);

    return { ok: true, outputResultId: outId };
  }
}

/** Back-compat alias (Phase 4 name). */
export const InMemoryTcrcServicePart2 = TcrcServicePart2;
