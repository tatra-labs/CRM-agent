"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo } from "react";

import { useDemoSettings } from "@/components/demo/demo-settings-provider";
import {
  useTraceRegistry,
  type RemoteTraceSummary,
  type TraceRegistryEntry,
} from "@/components/demo/trace-registry-provider";

function shortId(id: string): string {
  return id.length > 14 ? `${id.slice(0, 8)}…` : id;
}

export type AgentFilter = "all" | "1" | "2";

type OptionRoute = "ask" | "chat" | "unknown";

function parseAgentFilter(v: string | null): AgentFilter {
  if (v === "1" || v === "2") return v;
  return "all";
}

function mergeTraceOptions(
  entries: TraceRegistryEntry[],
  remote: RemoteTraceSummary[],
): { trace_id: string; label: string; route: OptionRoute }[] {
  const seen = new Set<string>();
  const out: { trace_id: string; label: string; route: OptionRoute }[] = [];
  for (const e of entries) {
    if (seen.has(e.trace_id)) continue;
    seen.add(e.trace_id);
    out.push({
      trace_id: e.trace_id,
      label: `${shortId(e.trace_id)} · ${e.route}${
        e.session_id ? ` · ${shortId(e.session_id)}` : ""
      }`,
      route: e.route === "ask" || e.route === "chat" ? e.route : "unknown",
    });
  }
  for (const r of remote) {
    if (seen.has(r.trace_id)) continue;
    seen.add(r.trace_id);
    const routeHint =
      r.route?.includes("chat") ? "chat" : r.route?.includes("ask") ? "ask" : "unknown";
    out.push({
      trace_id: r.trace_id,
      label: `${shortId(r.trace_id)} · list${r.route ? ` · ${r.route}` : ""}`,
      route: routeHint,
    });
  }
  return out;
}

function filterByAgent(
  opts: { trace_id: string; label: string; route: OptionRoute }[],
  agent: AgentFilter,
) {
  if (agent === "all") return opts;
  if (agent === "1") return opts.filter((o) => o.route === "ask");
  return opts.filter((o) => o.route === "chat" || o.route === "unknown");
}

function buildObservationUrl(sp: URLSearchParams, overrides: Record<string, string | undefined>) {
  const p = new URLSearchParams(sp.toString());
  for (const [k, v] of Object.entries(overrides)) {
    if (v === undefined || v === "") p.delete(k);
    else p.set(k, v);
  }
  return `/demo/observation?${p.toString()}`;
}

type Props = {
  initialAgent?: string;
  initialTraceId?: string;
  initialSessionId?: string;
  searchQuery: string;
  onSearchQueryChange: (q: string) => void;
};

/**
 * Filters + run/trace selector (`plan/frontend_plan.md` §10.1, `doc/frontend-design.md` §9.2).
 */
export function ObservationTraceBar({
  initialAgent,
  initialTraceId,
  initialSessionId,
  searchQuery,
  onSearchQueryChange,
}: Props) {
  const router = useRouter();
  const sp = useSearchParams();
  const { lockedSession } = useDemoSettings();
  const {
    entries,
    remoteSummaries,
    remoteListLoaded,
    lastEmbeddedTrace,
    refreshRemoteTraces,
  } = useTraceRegistry();

  const agentFilter = parseAgentFilter(
    sp.get("agent") ?? initialAgent ?? null,
  );

  const traceIdFromUrl = sp.get("trace_id") ?? sp.get("trace") ?? initialTraceId ?? "";
  const sessionFromUrl = sp.get("session_id") ?? initialSessionId ?? "";

  const allOptions = useMemo(
    () => mergeTraceOptions(entries, remoteSummaries),
    [entries, remoteSummaries],
  );

  const options = useMemo(
    () => filterByAgent(allOptions, agentFilter),
    [allOptions, agentFilter],
  );

  const sessionOptions = useMemo(() => {
    const ids = new Set<string>();
    for (const e of entries) {
      if (e.route === "chat" && e.session_id) ids.add(e.session_id);
    }
    if (lockedSession?.sessionId) ids.add(lockedSession.sessionId);
    if (sessionFromUrl) ids.add(sessionFromUrl);
    return [...ids].sort();
  }, [entries, lockedSession?.sessionId, sessionFromUrl]);

  const push = useCallback(
    (overrides: Record<string, string | undefined>) => {
      router.push(buildObservationUrl(sp, overrides));
    },
    [router, sp],
  );

  const onChangeTrace = useCallback(
    (tid: string) => {
      const entry = entries.find((e) => e.trace_id === tid);
      const agent =
        entry?.route === "chat"
          ? "2"
          : entry?.route === "ask"
            ? "1"
            : agentFilter === "all"
              ? "1"
              : agentFilter;
      const sid =
        entry?.route === "chat" && entry.session_id
          ? entry.session_id
          : sessionFromUrl || undefined;
      push({
        trace_id: tid || undefined,
        agent: tid ? agent : undefined,
        session_id: sid,
      });
    },
    [entries, agentFilter, sessionFromUrl, push],
  );

  const onAgentFilterChange = useCallback(
    (next: AgentFilter) => {
      const o: Record<string, string | undefined> = {
        agent: next === "all" ? undefined : next,
      };
      if (next === "1") {
        o.session_id = undefined;
      }
      push(o);
    },
    [push],
  );

  const onSessionChange = useCallback(
    (sid: string) => {
      push({ session_id: sid || undefined });
    },
    [push],
  );

  const currentTrace = traceIdFromUrl;
  const currentInOptions = options.some((o) => o.trace_id === currentTrace);

  return (
    <section className="obs-trace-bar" aria-label="Observation filters">
      <div className="obs-trace-bar__row obs-trace-bar__row--filters">
        <div className="obs-trace-bar__field">
          <label className="obs-trace-bar__label" htmlFor="obs-agent-filter">
            Agent
          </label>
          <select
            id="obs-agent-filter"
            className="obs-trace-bar__select obs-trace-bar__select--narrow"
            value={agentFilter === "all" ? "all" : agentFilter}
            onChange={(e) => onAgentFilterChange(parseAgentFilter(e.target.value))}
          >
            <option value="all">All</option>
            <option value="1">Agent 1 (Part 2)</option>
            <option value="2">Agent 2 (Part 3)</option>
          </select>
        </div>
        <div className="obs-trace-bar__field">
          <label
            className="obs-trace-bar__label"
            htmlFor="obs-session-filter"
            title={agentFilter === "1" ? "Session applies to Agent 2 only" : ""}
          >
            Session
          </label>
          <select
            id="obs-session-filter"
            className="obs-trace-bar__select obs-trace-bar__select--narrow"
            value={sessionFromUrl}
            onChange={(e) => onSessionChange(e.target.value)}
            disabled={agentFilter === "1"}
          >
            <option value="">
              {agentFilter === "1" ? "N/A (Agent 1)" : "Any session…"}
            </option>
            {sessionOptions.map((id) => (
              <option key={id} value={id}>
                {shortId(id)}
              </option>
            ))}
          </select>
        </div>
        <div className="obs-trace-bar__field obs-trace-bar__field--grow">
          <label className="obs-trace-bar__label" htmlFor="obs-tree-search">
            Search tree
          </label>
          <input
            id="obs-tree-search"
            type="search"
            className="obs-trace-bar__search"
            placeholder="Filter by substring (tools, errors, JSON)…"
            value={searchQuery}
            onChange={(e) => onSearchQueryChange(e.target.value)}
            autoComplete="off"
          />
        </div>
      </div>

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
            if (v) onChangeTrace(v);
          }}
        >
          <option value="">
            {options.length === 0
              ? remoteListLoaded
                ? "No traces in this filter — use Agent 1 / 2 or refresh"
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
          {agentFilter !== "all" ? (
            <>
              <code className="demo-shell__code">agent={agentFilter}</code>
              {" · "}
            </>
          ) : null}
          <code className="demo-shell__code">trace_id={currentTrace}</code>
          {sessionFromUrl && agentFilter !== "1" ? (
            <>
              {" "}
              ·{" "}
              <code className="demo-shell__code">
                session_id={sessionFromUrl}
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
