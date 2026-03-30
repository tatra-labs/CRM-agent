import { randomBytes } from "node:crypto";

import type { TcrcAddPayload, TcrcResultId } from "@/lib/server/agent-part2/types";

import type { TcrcListOpRow } from "@/lib/server/agent-part2/tools";

/**
 * In-request TCRC (RAM) for Part 2. Phase 5 can swap for persisted storage without changing agent contracts.
 */
export class InMemoryTcrcServicePart2 {
  private readonly entries = new Map<string, unknown>();
  private readonly ops = new Map<string, TcrcListOpRow[]>();

  private makeId(): TcrcResultId {
    const suffix = randomBytes(6).toString("hex");
    return `R${suffix}` as TcrcResultId;
  }

  add(payload: TcrcAddPayload): TcrcResultId {
    const id = this.makeId();
    this.entries.set(id, {
      raw: payload.raw_result,
      summary: payload.summary,
      scope_company_ids: payload.scope_company_ids,
      session_id: payload.session_id,
      turn_id: payload.turn_id,
      source_tool_call_id: payload.source_tool_call_id,
    });
    const list = this.ops.get(payload.session_id) ?? [];
    this.ops.set(payload.session_id, list);
    return id;
  }

  get(resultId: TcrcResultId): unknown | null {
    return this.entries.get(resultId) ?? null;
  }

  listOps(sessionId: string): TcrcListOpRow[] {
    return this.ops.get(sessionId) ?? [];
  }
}
