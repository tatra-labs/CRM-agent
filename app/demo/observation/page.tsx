import { ObservationScopePanel } from "@/components/demo/observation-scope-panel";
import { DemoTabPlaceholder } from "@/components/demo/demo-tab-placeholder";

type SearchParams = { agent?: string | string[]; trace?: string | string[] };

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
  const trace = first(sp.trace);
  const deep =
    agent !== undefined || trace !== undefined
      ? ` Deep link: agent=${agent ?? "—"}, trace=${trace ?? "—"}.`
      : "";

  return (
    <>
      <ObservationScopePanel />
      <DemoTabPlaceholder
        title="Observation"
        description={`Trace tree and GET /api/debug/traces/:trace_id will land in Phase 10.${deep}`}
      />
    </>
  );
}
