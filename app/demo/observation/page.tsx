import { ObservationScopePanel } from "@/components/demo/observation-scope-panel";
import { ObservationTraceBar } from "@/components/demo/observation-trace-bar";
import { ObservationTraceDetail } from "@/components/demo/observation-trace-detail";
import { DemoTabPlaceholder } from "@/components/demo/demo-tab-placeholder";

type SearchParams = {
  agent?: string | string[];
  trace?: string | string[];
  trace_id?: string | string[];
  session_id?: string | string[];
};

function first(v: string | string[] | undefined): string | undefined {
  if (v === undefined) return undefined;
  return Array.isArray(v) ? v[0] : v;
}

export default async function ObservationPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const sp = await searchParams;
  const agent = first(sp.agent);
  const traceId = first(sp.trace_id) ?? first(sp.trace);
  const sessionId = first(sp.session_id);
  const deep =
    agent !== undefined ||
    traceId !== undefined ||
    sessionId !== undefined
      ? ` Deep link: agent=${agent ?? "—"}, trace_id=${traceId ?? "—"}, session_id=${sessionId ?? "—"}.`
      : "";

  return (
    <>
      <ObservationScopePanel />
      <ObservationTraceBar
        initialAgent={agent}
        initialTraceId={traceId}
        initialSessionId={sessionId}
      />
      <ObservationTraceDetail
        traceId={traceId}
        agent={agent}
        sessionId={sessionId}
      />
      <DemoTabPlaceholder
        title="Observation"
        description={`Interactive trace tree lands in Phase 10.${deep}`}
      />
    </>
  );
}
