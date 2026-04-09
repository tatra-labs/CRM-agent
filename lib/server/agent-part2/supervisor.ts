import {
  dispatchChildPart2,
  mergePlanPart2,
  resolveChildTargetPart2,
  type SupervisorChildDepsPart2,
} from "@/lib/server/agent-part2/dispatcher";
import { evaluateSufficiencyPart2, type FulfilledSourcePart2 } from "@/lib/server/agent-part2/sufficiency";
import type { AgentStatePart2, SupervisorDecision } from "@/lib/server/agent-part2/types";
import { hasCompanyScope } from "@/lib/server/agent-part2/types";
import type { AgentToolAdaptersPart2 } from "@/lib/server/agent-part2/tools";
import { emptyCompanyScopeErrorPart2 } from "@/lib/server/agent-part2/tools";

export type SupervisorDecideContextPart2 = {
  state: AgentStatePart2;
  step: number;
  webSearchCount: number;
  fulfilledSources: ReadonlySet<FulfilledSourcePart2>;
};

export type SupervisorLoopDepsPart2 = {
  decide: (ctx: SupervisorDecideContextPart2) => Promise<SupervisorDecision>;
  children: SupervisorChildDepsPart2;
  tools?: AgentToolAdaptersPart2;
};

export type SupervisorLoopOptionsPart2 = {
  maxSteps?: number;
  maxWebSearches?: number;
  /** When true, allows SQL/Cypher dispatch without a prior clarifier output (tests only). */
  allowDbWithoutClarifier?: boolean;
};

export type SupervisorStepEventPart2 = {
  step: number;
  kind: "supervisor_decision" | "child_dispatch" | "tool_invoke" | "stop";
  detail: Record<string, unknown>;
};

/**
 * Canonical supervisor loop for Part 2 (stateless): parse supervisor decisions, dispatch children,
 * invoke internet search with a per-turn budget, and record sufficiency on the plan.
 */
export async function runSupervisorTurnPart2(
  state: AgentStatePart2,
  deps: SupervisorLoopDepsPart2,
  options?: SupervisorLoopOptionsPart2 & {
    onStep?: (event: SupervisorStepEventPart2) => void;
  },
): Promise<AgentStatePart2> {
  const maxSteps = options?.maxSteps ?? 6;
  const maxWebSearches = options?.maxWebSearches ?? 8;
  const allowDbWithoutClarifier = options?.allowDbWithoutClarifier ?? false;
  const onStep = options?.onStep;

  if (!hasCompanyScope(state)) {
    onStep?.({ step: 0, kind: "stop", detail: { reason: "empty_scope" } });
    return {
      ...state,
      stopReason: emptyCompanyScopeErrorPart2().message,
      activeStep: "blocked_empty_scope",
    };
  }

  let current: AgentStatePart2 = state;
  let webSearchCount = 0;
  const fulfilledSources = new Set<FulfilledSourcePart2>();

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
        plan: mergePlanPart2(current.plan, {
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
        plan: mergePlanPart2(current.plan, {
          missing_information: decision.missing_information,
          supervisor_rationale: decision.rationale,
        }),
      };
    }

    if (decision.next_action === "invoke_tool") {
      if (decision.tool_name !== "internet_search") {
        current = {
          ...current,
          plan: mergePlanPart2(current.plan, {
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
          plan: mergePlanPart2(current.plan, { web_search_budget: maxWebSearches }),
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

      const suff = evaluateSufficiencyPart2({
        clarifiedIntent: current.clarifiedIntent,
        fulfilledSources,
        tcrcResultIds: current.toolCallResultCache.result_ids,
      });
      current = {
        ...current,
        plan: mergePlanPart2(current.plan, { sufficiency: suff }),
      };
      continue;
    }

    if (decision.next_action === "call_child") {
      const rawChild = decision.next_child;
      if (!rawChild) {
        current = {
          ...current,
          stopReason: "missing_next_child",
          plan: mergePlanPart2(current.plan, { error: "call_child_without_next_child" }),
        };
        break;
      }
      const target = resolveChildTargetPart2(rawChild, current, {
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

      current = await dispatchChildPart2({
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

      const suff = evaluateSufficiencyPart2({
        clarifiedIntent: current.clarifiedIntent,
        fulfilledSources,
        tcrcResultIds: current.toolCallResultCache.result_ids,
      });
      current = {
        ...current,
        plan: mergePlanPart2(current.plan, { sufficiency: suff }),
      };
      continue;
    }

    current = {
      ...current,
      plan: mergePlanPart2(current.plan, {
        unknown_next_action: decision.next_action,
      }),
    };
  }

  return {
    ...current,
    stopReason: current.stopReason ?? "max_steps",
    plan: mergePlanPart2(current.plan, { loop_exhausted: true }),
  };
}
