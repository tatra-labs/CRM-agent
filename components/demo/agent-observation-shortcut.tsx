"use client";

import Link from "next/link";
import { useMemo } from "react";

import { useDemoSettings } from "@/components/demo/demo-settings-provider";
import { useTraceRegistry } from "@/components/demo/trace-registry-provider";
import { buildObservationHref } from "@/lib/demo/observation-links";

type Variant = "agent1" | "agent2";

/**
 * Deep-link to Observation with the latest ask (1) or chat (2) trace when
 * available (`plan/frontend_plan.md` §2.3).
 */
export function AgentObservationShortcut({ variant }: { variant: Variant }) {
  const { entries, lastEmbeddedTrace } = useTraceRegistry();
  const { lockedSession } = useDemoSettings();

  const href = useMemo(() => {
    if (variant === "agent1") {
      const e = entries.find((x) => x.route === "ask");
      if (e) {
        return buildObservationHref({
          traceId: e.trace_id,
          agent: "1",
        });
      }
      if (lastEmbeddedTrace?.trace_id) {
        return buildObservationHref({
          traceId: lastEmbeddedTrace.trace_id,
          agent: "1",
        });
      }
      return null;
    }
    const e = entries.find((x) => x.route === "chat");
    if (e) {
      return buildObservationHref({
        traceId: e.trace_id,
        agent: "2",
        sessionId: e.session_id ?? lockedSession?.sessionId,
      });
    }
    return null;
  }, [entries, lastEmbeddedTrace?.trace_id, lockedSession?.sessionId, variant]);

  if (!href) {
    return (
      <p className="agent-obs-shortcut agent-obs-shortcut--empty">
        No trace in this session yet. After a successful ask or chat, use{" "}
        <strong>Open in Observation</strong> with{" "}
        <code className="demo-shell__code">trace_id</code>,{" "}
        <code className="demo-shell__code">agent</code>, and (for Agent 2){" "}
        <code className="demo-shell__code">session_id</code>.
      </p>
    );
  }

  return (
    <p className="agent-obs-shortcut">
      <Link className="agent-obs-shortcut__link" href={href}>
        Open in Observation
      </Link>{" "}
      <span className="agent-obs-shortcut__muted">
        ({variant === "agent1" ? "Agent 1" : "Agent 2"} · uses latest trace in
        registry)
      </span>
    </p>
  );
}
