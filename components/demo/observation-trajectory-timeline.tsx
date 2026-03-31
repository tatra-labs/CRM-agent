"use client";

import { useMemo } from "react";

import { JsonCollapse } from "@/components/shared";
import type { DebugTraceDetail } from "@/lib/types/api";

type Props = {
  detail: DebugTraceDetail;
};

type TimelineItem = {
  ts: string;
  title: string;
  subtitle?: string;
  payload: unknown;
};

function toArray(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

function iso(v: unknown): string {
  if (typeof v === "string") return v;
  return new Date().toISOString();
}

function getTrajectoryBlock(detail: DebugTraceDetail): Record<string, unknown> {
  const t = (detail as Record<string, unknown>).trajectory;
  return t && typeof t === "object" ? (t as Record<string, unknown>) : {};
}

function summarizeEventKind(v: unknown): string {
  if (!v || typeof v !== "object") return "event";
  const o = v as Record<string, unknown>;
  return typeof o.event_kind === "string"
    ? o.event_kind
    : typeof o.kind === "string"
      ? o.kind
      : "event";
}

export function ObservationTrajectoryTimeline({ detail }: Props) {
  const items = useMemo(() => {
    const traceSummary =
      (detail.final_response as Record<string, unknown> | undefined)?.trace_summary ??
      {};
    const traj = getTrajectoryBlock(detail);
    const stepEvents = toArray(traj.step_events);
    const toolCalls = toArray(traj.tool_calls);
    const tcrc = toArray(traj.tcrc_entries);
    const deadLetters = toArray(traj.dead_letters);
    const referrals = toArray(traj.referrals);
    const memoryLayer = toArray(traj.memory_layer);
    const runTrajectory = toArray(
      (traceSummary as Record<string, unknown>)?.trajectory,
    );

    const timeline: TimelineItem[] = [];
    for (const e of stepEvents) {
      const o = e as Record<string, unknown>;
      timeline.push({
        ts: iso(o.created_at),
        title: `Step ${String(o.step_index ?? "?")} · ${summarizeEventKind(e)}`,
        subtitle:
          typeof o.prompt_version === "string"
            ? `prompt=${o.prompt_version}`
            : undefined,
        payload: e,
      });
    }
    for (const t of toolCalls) {
      const o = t as Record<string, unknown>;
      timeline.push({
        ts: iso(o.ts),
        title: `Tool · ${String(o.tool_name ?? "unknown")}`,
        subtitle:
          typeof o.status === "string"
            ? `${o.status}${o.duration_ms != null ? ` · ${o.duration_ms}ms` : ""}`
            : undefined,
        payload: t,
      });
    }
    for (const e of tcrc) {
      const o = e as Record<string, unknown>;
      timeline.push({
        ts: iso(o.created_at),
        title: `TCRC · ${String(o.result_type ?? "entry")}`,
        subtitle: typeof o.id === "string" ? o.id : undefined,
        payload: e,
      });
    }
    for (const e of referrals) {
      const o = e as Record<string, unknown>;
      timeline.push({
        ts: iso(o.created_at),
        title: "Referral resolution",
        subtitle:
          typeof o.resolved_id === "string" ? `referent=${o.resolved_id}` : undefined,
        payload: e,
      });
    }
    for (const e of memoryLayer) {
      const o = e as Record<string, unknown>;
      timeline.push({
        ts: iso(o.created_at),
        title: `Memory · ${String(o.kind ?? "entry")}`,
        subtitle: typeof o.id === "string" ? o.id : undefined,
        payload: e,
      });
    }
    for (const e of deadLetters) {
      const o = e as Record<string, unknown>;
      timeline.push({
        ts: iso(o.created_at),
        title: `Dead letter · ${String(o.tool_name ?? "tool")}`,
        subtitle:
          typeof o.failure_stage === "string" ? o.failure_stage : undefined,
        payload: e,
      });
    }
    for (const e of runTrajectory) {
      const o = e as Record<string, unknown>;
      timeline.push({
        ts: iso(o.ts),
        title: `Runtime phase · ${String(o.phase ?? "phase")}`,
        subtitle: typeof o.child === "string" ? `child=${o.child}` : undefined,
        payload: e,
      });
    }

    timeline.sort((a, b) => a.ts.localeCompare(b.ts));
    return timeline;
  }, [detail]);

  return (
    <section className="obs-trajectory" aria-label="Detailed trajectory timeline">
      <div className="obs-trajectory__head">
        <h3 className="obs-trajectory__title">Detailed Agentic Timeline</h3>
        <span className="obs-trajectory__count">{items.length} events</span>
      </div>
      {items.length === 0 ? (
        <p className="obs-trajectory__empty">No detailed trajectory rows available.</p>
      ) : (
        <ol className="obs-trajectory__list">
          {items.map((item, idx) => (
            <li key={`${item.ts}-${idx}`} className="obs-trajectory__item">
              <div className="obs-trajectory__meta">
                <span className="obs-trajectory__ts">{item.ts}</span>
                <span className="obs-trajectory__name">{item.title}</span>
                {item.subtitle ? (
                  <span className="obs-trajectory__sub">{item.subtitle}</span>
                ) : null}
              </div>
              <JsonCollapse
                data={item.payload}
                label={`event_${idx}`}
                defaultOpen={idx < 3}
              />
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

