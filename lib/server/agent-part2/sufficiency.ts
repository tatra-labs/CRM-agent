import type { ClarifiedIntent } from "@/lib/server/agent-part2/types";

/** Data sources the loop tracks as fulfilled (tool runs), aligned with `ClarifiedIntent.required_sources`. */
export type FulfilledSourcePart2 = "sql" | "cypher" | "web";

export type SufficiencyInputPart2 = {
  clarifiedIntent: ClarifiedIntent | undefined;
  fulfilledSources: ReadonlySet<FulfilledSourcePart2>;
  tcrcResultIds: readonly string[];
};

export type SufficiencyResultPart2 = {
  sufficient: boolean;
  blockingGaps: string[];
};

/**
 * Pure sufficiency check: required sources vs what the turn has executed,
 * plus a lightweight TCRC presence check when DB sources were required.
 */
export function evaluateSufficiencyPart2(
  input: SufficiencyInputPart2,
): SufficiencyResultPart2 {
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
