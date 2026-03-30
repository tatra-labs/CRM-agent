import {
  dispatchChildPart3,
  mergePlanPart3,
  resolveChildTargetPart3,
  type SupervisorChildDepsPart3,
} from "@/lib/server/agent-part3/dispatcher";
import { evaluateSufficiencyPart3, type FulfilledSourcePart3 } from "@/lib/server/agent-part3/sufficiency";
import type { AgentStatePart3, SupervisorDecision } from "@/lib/server/agent-part3/types";
import { hasCompanyScope } from "@/lib/server/agent-part3/types";
import type { AgentToolAdaptersPart3 } from "@/lib/server/agent-part3/tools";
import { emptyCompanyScopeErrorPart3 } from "@/lib/server/agent-part3/tools";

export type SupervisorDecideContextPart3 = {
  state: AgentStatePart3;
  step: number;
  webSearchCount: number;
  fulfilledSources: ReadonlySet<FulfilledSourcePart3>;
};

export type SupervisorLoopDepsPart3 = {
  decide: (ctx: SupervisorDecideContextPart3) => Promise<SupervisorDecision>;
  children: SupervisorChildDepsPart3;
  tools?: AgentToolAdaptersPart3;
};

export type SupervisorLoopOptionsPart3 = {
  maxSteps?: number;
  maxWebSearches?: number;
  /** When true, allows SQL/Cypher dispatch without a prior clarifier output (tests only). */
  allowDbWithoutClarifier?: boolean;
};

export type SupervisorStepEventPart3 = {
  step: number;
  kind: "supervisor_decision" | "child_dispatch" | "tool_invoke" | "stop";
  detail: Record<string, unknown>;
};

/**
 * Canonical supervisor loop for Part 3 (stateful): same spine as Part 2, plus referral / TCRC
 * management children and referral cache updates inside the dispatcher.
 */
export async function runSupervisorTurnPart3(
  state: AgentStatePart3,
  deps: SupervisorLoopDepsPart3,
  options?: SupervisorLoopOptionsPart3 & {
    onStep?: (event: SupervisorStepEventPart3) => void;
  },
): Promise<AgentStatePart3> {
  const maxSteps = options?.maxSteps ?? 6;
  const maxWebSearches = options?.maxWebSearches ?? 8;
  const allowDbWithoutClarifier = options?.allowDbWithoutClarifier ?? false;
  const onStep = options?.onStep;

  if (!hasCompanyScope(state)) {
    onStep?.({ step: 0, kind: "stop", detail: { reason: "empty_scope" } });
    return {
      ...state,
      stopReason: emptyCompanyScopeErrorPart3().message,
      activeStep: "blocked_empty_scope",
    };
  }

  let current: AgentStatePart3 = state;
  let webSearchCount = 0;
  const fulfilledSources = new Set<FulfilledSourcePart3>();

  for (let step = 0; step < maxSteps; step += 1) {
    const decision = await deps.decide({
      state: current,
      step,
      webSearchCount,
      fulfilledSources,
    });

    onStep?.({
      step,
      kind: "supervisor_decision",
      detail: { decision },
    });

    if (decision.next_action === "stop" || decision.next_action === "finalize") {
      onStep?.({ step, kind: "stop", detail: { reason: decision.next_action } });
      return {
        ...current,
        stopReason: decision.next_action === "finalize" ? "finalize" : "stop",
        activeStep: decision.step_goal ?? current.activeStep ?? "done",
        plan: mergePlanPart3(current.plan, {
          final_response_outline: decision.final_response_outline ?? [],
          supervisor_rationale: decision.rationale,
        }),
      };
    }

    if (decision.next_action === "ask_user") {
      return {
        ...current,
        stopReason: "ask_user",
        activeStep: "ask_user",
        plan: mergePlanPart3(current.plan, {
          missing_information: decision.missing_information,
          supervisor_rationale: decision.rationale,
        }),
      };
    }

    if (decision.next_action === "invoke_tool") {
      if (decision.tool_name !== "internet_search") {
        current = {
          ...current,
          plan: mergePlanPart3(current.plan, {
            unsupported_invoke_tool: decision.tool_name,
          }),
        };
        continue;
      }
      if (!deps.tools) {
        current = {
          ...current,
          stopReason: "tools_adapter_missing",
          activeStep: "invoke_tool_error",
        };
        break;
      }
      if (webSearchCount >= maxWebSearches) {
        current = {
          ...current,
          stopReason: "web_search_budget_exhausted",
          plan: mergePlanPart3(current.plan, { web_search_budget: maxWebSearches }),
        };
        break;
      }
      await deps.tools.internetSearch({
        query: decision.step_goal ?? current.userQuery.text,
        budget: { maxCalls: maxWebSearches, maxResults: 10 },
      });
      webSearchCount += 1;
      fulfilledSources.add("web");
      onStep?.({
        step,
        kind: "tool_invoke",
        detail: { tool: "internet_search", webSearchCount },
      });

      const suff = evaluateSufficiencyPart3({
        clarifiedIntent: current.clarifiedIntent,
        fulfilledSources,
        tcrcResultIds: current.toolCallResultCache.result_ids,
      });
      current = {
        ...current,
        plan: mergePlanPart3(current.plan, { sufficiency: suff }),
      };
      continue;
    }

    if (decision.next_action === "call_child") {
      const rawChild = decision.next_child;
      if (!rawChild) {
        current = {
          ...current,
          stopReason: "missing_next_child",
          plan: mergePlanPart3(current.plan, { error: "call_child_without_next_child" }),
        };
        break;
      }
      const target = resolveChildTargetPart3(rawChild, current, {
        allowDbWithoutClarifier,
      });

      onStep?.({
        step,
        kind: "child_dispatch",
        detail: {
          requested: rawChild,
          resolved: target,
          forced_clarifier: target !== rawChild,
        },
      });

      current = await dispatchChildPart3({
        child: target,
        state: current,
        deps: deps.children,
      });

      if (target === "sql_querying") {
        fulfilledSources.add("sql");
      }
      if (target === "cypher_querying") {
        fulfilledSources.add("cypher");
      }

      const suff = evaluateSufficiencyPart3({
        clarifiedIntent: current.clarifiedIntent,
        fulfilledSources,
        tcrcResultIds: current.toolCallResultCache.result_ids,
      });
      current = {
        ...current,
        plan: mergePlanPart3(current.plan, { sufficiency: suff }),
      };
      continue;
    }

    current = {
      ...current,
      plan: mergePlanPart3(current.plan, {
        unknown_next_action: decision.next_action,
      }),
    };
  }

  return {
    ...current,
    stopReason: current.stopReason ?? "max_steps",
    plan: mergePlanPart3(current.plan, { loop_exhausted: true }),
  };
}
