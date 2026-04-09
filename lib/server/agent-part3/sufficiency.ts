import type { ClarifiedIntent } from "@/lib/server/agent-part3/types";

/** Data sources the loop tracks as fulfilled (tool runs), aligned with `ClarifiedIntent.required_sources`. */
export type FulfilledSourcePart3 = "sql" | "cypher" | "web";

export type SufficiencyInputPart3 = {
  clarifiedIntent: ClarifiedIntent | undefined;
  fulfilledSources: ReadonlySet<FulfilledSourcePart3>;
  tcrcResultIds: readonly string[];
};

export type SufficiencyResultPart3 = {
  sufficient: boolean;
  blockingGaps: string[];
};

/**
 * Pure sufficiency check: required sources vs what the turn has executed,
 * plus a lightweight TCRC presence check when DB sources were required.
 */
export function evaluateSufficiencyPart3(
  input: SufficiencyInputPart3,
): SufficiencyResultPart3 {
  const blockingGaps: string[] = [];

  if (!input.clarifiedIntent) {
    blockingGaps.push("missing_clarified_intent");
    return { sufficient: false, blockingGaps };
  }

  for (const src of input.clarifiedIntent.required_sources) {
    if (!input.fulfilledSources.has(src)) {
      blockingGaps.push(`missing_source:${src}`);
    }
  }

  const needsDb = input.clarifiedIntent.required_sources.some(
    (s) => s === "sql" || s === "cypher",
  );
  if (needsDb && input.tcrcResultIds.length === 0 && blockingGaps.length === 0) {
    blockingGaps.push("no_tcrc_results_for_db_work");
  }

  return {
    sufficient: blockingGaps.length === 0,
    blockingGaps,
  };
}
