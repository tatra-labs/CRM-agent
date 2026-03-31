"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useMemo } from "react";

import { useTraceRegistry } from "@/components/demo/trace-registry-provider";

type AgentFilter = "all" | "1" | "2";

function shortId(id: string): string {
  return id.length > 14 ? `${id.slice(0, 8)}…` : id;
}

function parseAgentFilter(v: string | null): AgentFilter {
  if (v === "1" || v === "2") return v;
  return "all";
}

type SessionBucket = {
  key: string;
  label: string;
  systemType: string;
  route: string;
  traces: Array<{
    traceId: string;
    turnIndex?: number;
    userMessage?: string;
    startedAt?: string;
  }>;
};

export function ObservationSessionSidebar() {
  const { remoteSummaries } = useTraceRegistry();
  const sp = useSearchParams();
  const router = useRouter();
  const agent = parseAgentFilter(sp.get("agent"));
  const currentTraceId = sp.get("trace_id") ?? "";

  const sessions = useMemo(() => {
    const map = new Map<string, SessionBucket>();
    for (const row of remoteSummaries) {
      const raw = row as Record<string, unknown>;
      const traceId = typeof raw.trace_id === "string" ? raw.trace_id : "";
      if (!traceId) continue;
      const systemType =
        typeof raw.system_type === "string" ? raw.system_type : "unknown";
      if (agent === "1" && systemType !== "stateless_v1") continue;
      if (agent === "2" && systemType !== "stateful_v2") continue;
      const route = typeof raw.route === "string" ? raw.route : "";
      const sessionId =
        typeof raw.session_id === "string" && raw.session_id.length > 0
          ? raw.session_id
          : null;
      const agentSessionId =
        typeof raw.agent_session_id === "string" ? raw.agent_session_id : null;
      const bucketKey = sessionId ?? agentSessionId ?? traceId;
      const labelBase = sessionId ?? agentSessionId ?? traceId;
      const label =
        systemType === "stateful_v2"
          ? `Session ${shortId(labelBase)}`
          : `Ask run ${shortId(labelBase)}`;
      const existing = map.get(bucketKey) ?? {
        key: bucketKey,
        label,
        systemType,
        route,
        traces: [],
      };
      existing.traces.push({
        traceId,
        turnIndex:
          typeof raw.turn_index === "number" ? raw.turn_index : undefined,
        userMessage:
          typeof raw.user_message === "string" ? raw.user_message : undefined,
        startedAt:
          typeof raw.started_at === "string" ? raw.started_at : undefined,
      });
      map.set(bucketKey, existing);
    }
    const out = [...map.values()];
    for (const s of out) {
      s.traces.sort((a, b) => (b.startedAt ?? "").localeCompare(a.startedAt ?? ""));
    }
    out.sort((a, b) => (b.traces[0]?.startedAt ?? "").localeCompare(a.traces[0]?.startedAt ?? ""));
    return out;
  }, [remoteSummaries, agent]);

  return (
    <aside className="obs-session-sidebar" aria-label="Agent sessions">
      <h2 className="obs-session-sidebar__title">Sessions</h2>
      {sessions.length === 0 ? (
        <p className="obs-session-sidebar__empty">No sessions in current filter.</p>
      ) : (
        <ul className="obs-session-sidebar__list">
          {sessions.map((s) => (
            <li key={s.key} className="obs-session-sidebar__item">
              <div className="obs-session-sidebar__session">{s.label}</div>
              <div className="obs-session-sidebar__meta">
                {s.systemType === "stateful_v2" ? "Agent 2" : "Agent 1"} · {s.traces.length} trace
                {s.traces.length === 1 ? "" : "s"}
              </div>
              <ul className="obs-session-sidebar__traces">
                {s.traces.slice(0, 12).map((t) => (
                  <li key={t.traceId}>
                    <button
                      type="button"
                      className={
                        currentTraceId === t.traceId
                          ? "obs-session-sidebar__trace obs-session-sidebar__trace--active"
                          : "obs-session-sidebar__trace"
                      }
                      onClick={() => {
                        const p = new URLSearchParams(sp.toString());
                        p.set("trace_id", t.traceId);
                        p.set("agent", s.systemType === "stateful_v2" ? "2" : "1");
                        router.push(`/demo/observation?${p.toString()}`);
                      }}
                      title={t.userMessage ?? t.traceId}
                    >
                      {shortId(t.traceId)}
                      {typeof t.turnIndex === "number" ? ` · turn ${t.turnIndex}` : ""}
                    </button>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}

