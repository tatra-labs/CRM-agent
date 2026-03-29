"use client";

import { useRouter } from "next/navigation";
import { useCallback, useMemo } from "react";

import {
  useTraceRegistry,
  type RemoteTraceSummary,
  type TraceRegistryEntry,
} from "@/components/demo/trace-registry-provider";

function shortId(id: string): string {
  return id.length > 14 ? `${id.slice(0, 8)}…` : id;
}

function mergeTraceOptions(
  entries: TraceRegistryEntry[],
  remote: RemoteTraceSummary[],
): { trace_id: string; label: string }[] {
  const seen = new Set<string>();
  const out: { trace_id: string; label: string }[] = [];
  for (const e of entries) {
    if (seen.has(e.trace_id)) continue;
    seen.add(e.trace_id);
    out.push({
      trace_id: e.trace_id,
      label: `${shortId(e.trace_id)} · ${e.route}${
        e.session_id ? ` · ${shortId(e.session_id)}` : ""
      }`,
    });
  }
  for (const r of remote) {
    if (seen.has(r.trace_id)) continue;
    seen.add(r.trace_id);
    out.push({
      trace_id: r.trace_id,
      label: `${shortId(r.trace_id)} · list${r.route ? ` · ${r.route}` : ""}`,
    });
  }
  return out;
}

function buildObservationUrl(opts: {
  traceId: string;
  agent: string;
  sessionId?: string;
}): string {
  const params = new URLSearchParams();
  params.set("agent", opts.agent);
  params.set("trace_id", opts.traceId);
  if (opts.sessionId) params.set("session_id", opts.sessionId);
  return `/demo/observation?${params.toString()}`;
}

type Props = {
  initialAgent?: string;
  /** Preferred query key; legacy `trace` also supported server-side. */
  initialTraceId?: string;
  initialSessionId?: string;
};

/**
 * Run / trace selector — registry + optional `GET /api/debug/traces` list
 * (`plan/frontend_plan.md` §2.2).
 */
export function ObservationTraceBar({
  initialAgent,
  initialTraceId,
  initialSessionId,
}: Props) {
  const router = useRouter();
  const {
    entries,
    remoteSummaries,
    remoteListLoaded,
    lastEmbeddedTrace,
    refreshRemoteTraces,
  } = useTraceRegistry();

  const options = useMemo(
    () => mergeTraceOptions(entries, remoteSummaries),
    [entries, remoteSummaries],
  );

  const onChange = useCallback(
    (traceId: string) => {
      const entry = entries.find((e) => e.trace_id === traceId);
      const agent =
        entry?.route === "chat"
          ? "2"
          : entry?.route === "ask"
            ? "1"
            : (initialAgent ?? "1");
      const sessionId =
        entry?.route === "chat" && entry.session_id
          ? entry.session_id
          : initialSessionId;
      router.push(
        buildObservationUrl({
          traceId,
          agent,
          sessionId: sessionId || undefined,
        }),
      );
    },
    [entries, initialAgent, initialSessionId, router],
  );

  const currentTrace = initialTraceId ?? "";
  const currentInOptions = options.some((o) => o.trace_id === currentTrace);

  return (
    <section className="obs-trace-bar" aria-label="Trace selection">
      <div className="obs-trace-bar__row">
        <label className="obs-trace-bar__label" htmlFor="obs-trace-select">
          Run / trace
        </label>
        <select
          id="obs-trace-select"
          className="obs-trace-bar__select"
          value={currentTrace}
          onChange={(e) => {
            const v = e.target.value;
            if (v) onChange(v);
          }}
        >
          <option value="">
            {options.length === 0
              ? remoteListLoaded
                ? "No traces yet — use Agent 1 / 2 when wired"
                : "Loading trace list…"
              : "Select a trace…"}
          </option>
          {currentTrace && !currentInOptions ? (
            <option value={currentTrace}>
              {shortId(currentTrace)} · from URL
            </option>
          ) : null}
          {options.map((o) => (
            <option key={o.trace_id} value={o.trace_id}>
              {o.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="obs-trace-bar__refresh"
          onClick={() => void refreshRemoteTraces()}
          title="Refresh trace list from server"
        >
          Refresh list
        </button>
      </div>
      {currentTrace ? (
        <p className="obs-trace-bar__current">
          URL:{" "}
          {initialAgent ? (
            <>
              <code className="demo-shell__code">agent={initialAgent}</code>
              {" · "}
            </>
          ) : null}
          <code className="demo-shell__code">trace_id={currentTrace}</code>
          {initialSessionId ? (
            <>
              {" "}
              ·{" "}
              <code className="demo-shell__code">
                session_id={initialSessionId}
              </code>
            </>
          ) : null}
        </p>
      ) : null}
      {options.length === 0 && lastEmbeddedTrace?.trace_id ? (
        <p className="obs-trace-bar__fallback">
          Fallback — last embedded trace from session:{" "}
          <code className="demo-shell__code">{lastEmbeddedTrace.trace_id}</code>{" "}
          (<code className="demo-shell__code">sessionStorage</code>{" "}
          <code className="demo-shell__code">last_trace_payload</code>) — use
          when <code className="demo-shell__code">GET /api/debug/traces/:id</code>{" "}
          is unavailable.
        </p>
      ) : null}
    </section>
  );
}
