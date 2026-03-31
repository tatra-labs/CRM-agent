import { isReferralFeatureEnabled } from "@/lib/env";
import type { AgentStatePart3, ReferralResult } from "@/lib/server/agent-part3/types";

/**
 * Resolves deictic references to prior tool results or messages (Part 3).
 * Stub: does not resolve until a dedicated ranking model is wired.
 */
export async function runReferralAgentPart3(_state: AgentStatePart3): Promise<ReferralResult> {
  void _state;
  if (!isReferralFeatureEnabled()) {
    return {
      resolved: false,
      explanation: "Referral feature disabled (REFERRAL_ENABLED=false).",
    };
  }
  return {
    resolved: false,
    explanation: "Referral resolution not enabled for this deployment.",
  };
}
