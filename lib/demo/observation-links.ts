/**
 * Canonical Observation deep links (`plan/frontend_plan.md` §2.3).
 * Use with `next/link` or `router.push`.
 */
export function buildObservationHref(opts: {
  traceId: string;
  agent: "1" | "2";
  sessionId?: string;
}): string {
  const p = new URLSearchParams();
  p.set("agent", opts.agent);
  p.set("trace_id", opts.traceId);
  if (opts.sessionId) p.set("session_id", opts.sessionId);
  return `/demo/observation?${p.toString()}`;
}
