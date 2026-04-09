import dynamic from "next/dynamic";
import { Suspense } from "react";

const ObservationTab = dynamic(
  () =>
    import("@/components/demo/observation-tab").then((m) => ({
      default: m.ObservationTab,
    })),
  {
    loading: () => (
      <p className="obs-tab__loading" role="status">
        Loading Observation…
      </p>
    ),
    ssr: true,
  },
);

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
  const initialAgent = first(sp.agent);
  const initialTraceId = first(sp.trace_id) ?? first(sp.trace);
  const initialSessionId = first(sp.session_id);

  return (
    <Suspense
      fallback={
        <p className="obs-tab__loading" role="status">
          Loading Observation…
        </p>
      }
    >
      <ObservationTab
        initialAgent={initialAgent}
        initialTraceId={initialTraceId}
        initialSessionId={initialSessionId}
      />
    </Suspense>
  );
}
