import type {
  AgentId,
  AgentStatePart2,
  ClarifiedIntent,
  CypherAgentResult,
  ReferralResult,
  SqlAgentResult,
  TcrcResultId,
} from "@/lib/server/agent-part2/types";

export type TcrcManagementChildResultPart2 = {
  ok: boolean;
  output_result_id?: TcrcResultId;
  error?: string;
};

/**
 * Injectable child runners for the supervisor loop. Part 2 may omit referral / TCRC management
 * or provide stubs; the dispatcher still routes those `AgentId`s when the supervisor requests them.
 */
export type SupervisorChildDepsPart2 = {
  runClarifier: (state: AgentStatePart2) => Promise<ClarifiedIntent>;
  runSqlAgent: (state: AgentStatePart2) => Promise<SqlAgentResult>;
  runCypherAgent: (state: AgentStatePart2) => Promise<CypherAgentResult>;
  runReferral?: (state: AgentStatePart2) => Promise<ReferralResult>;
  runTcrcManagement?: (state: AgentStatePart2) => Promise<TcrcManagementChildResultPart2>;
};

export function mergePlanPart2(
  existing: AgentStatePart2["plan"],
  patch: Record<string, unknown>,
): Record<string, unknown> {
  return { ...(existing ?? {}), ...patch };
}

export type DispatchChildPart2Input = {
  child: AgentId;
  state: AgentStatePart2;
  deps: SupervisorChildDepsPart2;
};

/** Maps `next_child` to structured JSON merges into `AgentStatePart2`. */
export async function dispatchChildPart2(
  input: DispatchChildPart2Input,
): Promise<AgentStatePart2> {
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
        plan: mergePlanPart2(state.plan, { last_sql_result: result }),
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
        plan: mergePlanPart2(state.plan, { last_cypher_result: result }),
        activeStep: "after_cypher",
      };
    }
    case "referral": {
      if (deps.runReferral) {
        const referral = await deps.runReferral(state);
        return {
          ...state,
          plan: mergePlanPart2(state.plan, { last_referral: referral }),
          activeStep: "after_referral",
        };
      }
      return {
        ...state,
        plan: mergePlanPart2(state.plan, {
          referral_stub: true,
          referral_note: "Referral child not wired in Part 2; stubbed.",
        }),
        activeStep: "referral_stub",
      };
    }
    case "tcrc_management": {
      if (deps.runTcrcManagement) {
        const op = await deps.runTcrcManagement(state);
        return {
          ...state,
          plan: mergePlanPart2(state.plan, { last_tcrc_management: op }),
          activeStep: "after_tcrc_management",
        };
      }
      return {
        ...state,
        plan: mergePlanPart2(state.plan, {
          tcrc_management_stub: true,
          tcrc_management_note: "TCRC management not wired in Part 2; stubbed.",
        }),
        activeStep: "tcrc_management_stub",
      };
    }
    case "supervisor":
    default:
      return {
        ...state,
        plan: mergePlanPart2(state.plan, {
          dispatch_error: "invalid_child",
          invalid_child: child,
        }),
        activeStep: "dispatch_error",
      };
  }
}

export function resolveChildTargetPart2(
  requested: AgentId,
  state: AgentStatePart2,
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
