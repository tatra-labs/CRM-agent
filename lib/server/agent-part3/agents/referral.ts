import { isReferralFeatureEnabled } from "@/lib/env";
import {
  intentFromSummaryPayload,
  rankCandidatesForReferral,
  type ReferralCandidate,
} from "@/lib/server/agent-part3/referral-cache";
import { upsertReferral } from "@/lib/server/agent-part3/repositories/agent-repository";
import type { TcrcServicePart3 } from "@/lib/server/agent-part3/tcrc-service";
import type { AgentStatePart3, ReferralResult } from "@/lib/server/agent-part3/types";
import type { PoolClient } from "pg";

const MIN_SCORE_LEXICAL = 6;
const UUID_MATCH_SCORE = 100;

export type ReferralAgentContextPart3 = {
  tcrc: TcrcServicePart3;
  tx: PoolClient;
  agentSessionId: string;
  turnId: string;
};

/**
 * Resolves deictic references to prior tool results using TCRC timeline + lexical ranking.
 */
export async function runReferralAgentPart3(
  state: AgentStatePart3,
  ctx?: ReferralAgentContextPart3,
): Promise<ReferralResult> {
  if (!isReferralFeatureEnabled()) {
    return {
      resolved: false,
      explanation: "Referral feature disabled (REFERRAL_ENABLED=false).",
    };
  }

  if (!ctx) {
    return {
      resolved: false,
      explanation: "Referral context not wired for this run.",
    };
  }

  const { tcrc, tx, agentSessionId, turnId } = ctx;
  const entries = await tcrc.listRecent(40);
  if (entries.length === 0) {
    return {
      resolved: false,
      explanation: "No prior tool results in this session to refer to.",
    };
  }

  const candidates: ReferralCandidate[] = entries.map((e) => ({
    id: e.id,
    summaryIntent: intentFromSummaryPayload(e.summary_payload) || e.result_type,
    createdAt: e.created_at,
    resultType: e.result_type,
  }));

  const ranked = rankCandidatesForReferral(state.userQuery.text, candidates);
  const top = ranked[0];
  if (!top) {
    return {
      resolved: false,
      explanation:
        "Could not confidently match your reference to a prior result. Try naming the metric or pasting a TCRC id.",
    };
  }

  const uuidMatch = top.score >= UUID_MATCH_SCORE;
  if (!uuidMatch && top.score < MIN_SCORE_LEXICAL) {
    return {
      resolved: false,
      explanation:
        "Could not confidently match your reference to a prior result. Try naming the metric or pasting a TCRC id.",
    };
  }

  if (!uuidMatch && ranked.length > 1) {
    const second = ranked[1];
    if (second && top.score - second.score < 2.5 && top.score < 24) {
      return {
        resolved: false,
        explanation: "Multiple prior results could match; please clarify which one you mean.",
      };
    }
  }

  const referenceText = state.userQuery.text.trim().slice(0, 2000);
  await upsertReferral(tx, {
    agentSessionId,
    turnId,
    referenceText,
    resolvedType: "tool_result",
    resolvedId: top.id,
    confidence: Math.min(1, top.score / 50),
    resolutionRationale: `ranked_score=${top.score.toFixed(2)}`,
  });

  return {
    resolved: true,
    referent_type: "tool_result",
    referent_id: top.id,
    confidence: Math.min(1, top.score / 50),
    explanation: `Resolved to TCRC result ${top.id} (${candidates.find((c) => c.id === top.id)?.resultType ?? "result"}).`,
  };
}
