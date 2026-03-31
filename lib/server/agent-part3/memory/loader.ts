import type { PoolClient } from "pg";

import { isSemanticMemoryEnabled } from "@/lib/env";
import { SUPERVISOR_PROCEDURAL_MEMORY_PART3_V1 } from "@/lib/server/agent-part3/prompts/procedural-supervisor";
import {
  loadProceduralMemory,
  loadRecentTurnSummaries,
  loadSessionSummary,
  searchSemanticMemoriesLexical,
} from "@/lib/server/agent-part3/repositories/agent-repository";
import type { AgentStatePart3, SemanticFact, SessionSummary, TurnSummary } from "@/lib/server/agent-part3/types";

/** Matches optional seed in `db/migrations/009_procedural_memory_seed.sql`. */
export const DEFAULT_PROCEDURAL_MEMORY_NAME = "tatra_supervisor_v1";

export type MemoryPackPart3 = {
  /** For `buildAgentPromptPart3({ proceduralMemoryText })` — DB row or static fallback. */
  proceduralMemoryText: string;
  proceduralMemoryId?: string;
  /** Chronological order (oldest first). */
  recentTurns: TurnSummary[];
  sessionSummary: SessionSummary | null;
  semanticMemoryHits: SemanticFact[];
};

/**
 * Load path at turn start: procedural row (or static fallback), last N turn summaries,
 * latest session summary, lexical semantic hits (Phase 7).
 */
export async function loadMemoryPackForAgentTurn(
  client: PoolClient,
  input: {
    agentSessionId: string;
    userQueryText: string;
    proceduralMemoryName?: string;
    /** Default 15 per design. */
    recentTurnLimit?: number;
    semanticHitLimit?: number;
  },
): Promise<MemoryPackPart3> {
  const name = input.proceduralMemoryName ?? DEFAULT_PROCEDURAL_MEMORY_NAME;
  const recentLimit = input.recentTurnLimit ?? 15;
  const semanticLimit = input.semanticHitLimit ?? 8;

  const sessionSummary = await loadSessionSummary(client, input.agentSessionId);
  const proc = await loadProceduralMemory(client, name);
  const recentDesc = await loadRecentTurnSummaries(
    client,
    input.agentSessionId,
    recentLimit,
  );
  const semanticRaw = isSemanticMemoryEnabled()
    ? await searchSemanticMemoriesLexical(client, {
        agentSessionId: input.agentSessionId,
        queryText: input.userQueryText,
        sessionSummaryHint: sessionSummary?.summary_text,
        limit: semanticLimit,
      })
    : [];

  const recentTurns = [...recentDesc].reverse();

  const proceduralMemoryText = proc?.content ?? SUPERVISOR_PROCEDURAL_MEMORY_PART3_V1;

  const semanticMemoryHits: SemanticFact[] = semanticRaw.map((s) => ({
    semantic_memory_id: s.semantic_memory_id,
    fact: s.fact,
    confidence: s.confidence,
    ...(s.source_summary_id ? { source_summary_id: s.source_summary_id } : {}),
  }));

  return {
    proceduralMemoryText,
    proceduralMemoryId: proc?.id,
    recentTurns,
    sessionSummary,
    semanticMemoryHits,
  };
}

/** Merge DB-backed memory slices into AgentState (runtime injection uses these fields). */
export function applyMemoryPackToAgentState(
  state: AgentStatePart3,
  pack: MemoryPackPart3,
): AgentStatePart3 {
  return {
    ...state,
    proceduralMemoryId: pack.proceduralMemoryId,
    recentTurns: pack.recentTurns.length ? pack.recentTurns : undefined,
    sessionSummary: pack.sessionSummary ?? undefined,
    semanticMemoryHits: pack.semanticMemoryHits.length ? pack.semanticMemoryHits : undefined,
  };
}
