import type {
  AgentId,
  AgentStatePart3,
  ClarifiedIntent,
  CypherAgentResult,
  ReferralResult,
  SqlAgentResult,
  TcrcResultId,
} from "@/lib/server/agent-part3/types";

export type TcrcManagementChildResultPart3 = {
  ok: boolean;
  output_result_id?: TcrcResultId;
  error?: string;
};

/**
 * Injectable child runners for the supervisor loop. Part 3 includes referral and TCRC management.
 */
export type SupervisorChildDepsPart3 = {
  runClarifier: (state: AgentStatePart3) => Promise<ClarifiedIntent>;
  runSqlAgent: (state: AgentStatePart3) => Promise<SqlAgentResult>;
  runCypherAgent: (state: AgentStatePart3) => Promise<CypherAgentResult>;
  runReferral: (state: AgentStatePart3) => Promise<ReferralResult>;
  runTcrcManagement: (state: AgentStatePart3) => Promise<TcrcManagementChildResultPart3>;
};

export function mergePlanPart3(
  existing: AgentStatePart3["plan"],
  patch: Record<string, unknown>,
): Record<string, unknown> {
  return { ...(existing ?? {}), ...patch };
}

export type DispatchChildPart3Input = {
  child: AgentId;
  state: AgentStatePart3;
  deps: SupervisorChildDepsPart3;
};

/** Maps `next_child` to structured JSON merges into `AgentStatePart3`. */
export async function dispatchChildPart3(
  input: DispatchChildPart3Input,
): Promise<AgentStatePart3> {
  const { child, state, deps } = input;

  switch (child) {
    case "question_clarifying": {
      const intent = await deps.runClarifier(state);
      return {
        ...state,
        clarifiedIntent: intent,
        activeStep: "after_clarifier",
      };
    }
    case "sql_querying": {
      const result = await deps.runSqlAgent(state);
      const resultIds = [...state.toolCallResultCache.result_ids];
      if (result.tcrc_result_id) {
        resultIds.push(result.tcrc_result_id);
      }
      return {
        ...state,
        toolCallResultCache: { result_ids: resultIds },
        plan: mergePlanPart3(state.plan, { last_sql_result: result }),
        activeStep: "after_sql",
      };
    }
    case "cypher_querying": {
      const result = await deps.runCypherAgent(state);
      const resultIds = [...state.toolCallResultCache.result_ids];
      if (result.tcrc_result_id) {
        resultIds.push(result.tcrc_result_id);
      }
      return {
        ...state,
        toolCallResultCache: { result_ids: resultIds },
        plan: mergePlanPart3(state.plan, { last_cypher_result: result }),
        activeStep: "after_cypher",
      };
    }
    case "referral": {
      const referral = await deps.runReferral(state);
      const next: AgentStatePart3 = {
        ...state,
        plan: mergePlanPart3(state.plan, { last_referral: referral }),
        activeStep: "after_referral",
      };
      if (referral.resolved && referral.referent_id) {
        next.referralCache = {
          referent_id: referral.referent_id,
          confidence: referral.confidence,
        };
      }
      return next;
    }
    case "tcrc_management": {
      const op = await deps.runTcrcManagement(state);
      const resultIds = [...state.toolCallResultCache.result_ids];
      if (op.ok && op.output_result_id) {
        resultIds.push(op.output_result_id);
      }
      return {
        ...state,
        toolCallResultCache: { result_ids: resultIds },
        plan: mergePlanPart3(state.plan, { last_tcrc_management: op }),
        activeStep: "after_tcrc_management",
      };
    }
    case "supervisor":
    default:
      return {
        ...state,
        plan: mergePlanPart3(state.plan, {
          dispatch_error: "invalid_child",
          invalid_child: child,
        }),
        activeStep: "dispatch_error",
      };
  }
}

export function resolveChildTargetPart3(
  requested: AgentId,
  state: AgentStatePart3,
  options: { allowDbWithoutClarifier: boolean },
): AgentId {
  if (options.allowDbWithoutClarifier) {
    return requested;
  }
  if (
    (requested === "sql_querying" || requested === "cypher_querying") &&
    !state.clarifiedIntent
  ) {
    return "question_clarifying";
  }
  return requested;
}
