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
  stateSnapshot?: Record<string, unknown> | null;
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

function asObject(v: unknown): Record<string, unknown> | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  return v as Record<string, unknown>;
}

function stableJson(v: unknown): string {
  try {
    return JSON.stringify(v);
  } catch {
    return "";
  }
}

function stateDiff(
  prev: Record<string, unknown> | null,
  next: Record<string, unknown> | null,
): Array<{ key: string; before: unknown; after: unknown }> {
  if (!next) return [];
  const interestingKeys = [
    "activeStep",
    "stopReason",
    "clarifiedIntent",
    "tcrc",
    "referralCache",
    "recentTurns",
    "sessionSummary",
    "semanticMemoryHits",
    "proceduralMemoryId",
    "plan",
  ];
  const out: Array<{ key: string; before: unknown; after: unknown }> = [];
  for (const k of interestingKeys) {
    const b = prev?.[k];
    const a = next[k];
    if (stableJson(b) !== stableJson(a)) {
      out.push({ key: k, before: b, after: a });
    }
  }
  return out;
}

function asArray(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

function len(v: unknown): number {
  return asArray(v).length;
}

function semanticDiffSummaries(
  prev: Record<string, unknown> | null,
  next: Record<string, unknown> | null,
  diffs: Array<{ key: string; before: unknown; after: unknown }>,
): Array<{ text: string; tone: "progress" | "warn" | "error" | "info" }> {
  if (!next) return [];
  const out: Array<{ text: string; tone: "progress" | "warn" | "error" | "info" }> = [];

  const prevTcrc = len(prev?.tcrc);
  const nextTcrc = len(next.tcrc);
  if (prevTcrc !== nextTcrc) {
    const delta = nextTcrc - prevTcrc;
    out.push({
      text: `TCRC ${delta > 0 ? `+${delta}` : delta} (${nextTcrc} total)`,
      tone: delta > 0 ? "progress" : "warn",
    });
  }

  const prevTurns = len(prev?.recentTurns);
  const nextTurns = len(next.recentTurns);
  if (prevTurns !== nextTurns) {
    out.push({
      text: `Recent turn summaries ${prevTurns} -> ${nextTurns}`,
      tone: "info",
    });
  }

  const prevFacts = len(prev?.semanticMemoryHits);
  const nextFacts = len(next.semanticMemoryHits);
  if (prevFacts !== nextFacts) {
    out.push({
      text: `Semantic memory hits ${prevFacts} -> ${nextFacts}`,
      tone: nextFacts >= prevFacts ? "progress" : "warn",
    });
  }

  const prevReferral = asObject(prev?.referralCache ?? null);
  const nextReferral = asObject(next.referralCache ?? null);
  if (!prevReferral && nextReferral) {
    out.push({
      text: `Referral resolved -> ${String(nextReferral.referent_id ?? "unknown referent")}`,
      tone: "progress",
    });
  } else if (prevReferral && !nextReferral) {
    out.push({ text: "Referral cache cleared", tone: "warn" });
  } else if (
    prevReferral &&
    nextReferral &&
    stableJson(prevReferral) !== stableJson(nextReferral)
  ) {
    out.push({
      text: `Referral updated: ${String(prevReferral.referent_id ?? "?")} -> ${String(nextReferral.referent_id ?? "?")}`,
      tone: "info",
    });
  }

  const prevStop = typeof prev?.stopReason === "string" ? prev.stopReason : null;
  const nextStop = typeof next.stopReason === "string" ? next.stopReason : null;
  if (prevStop !== nextStop) {
    const tone =
      nextStop === "finalize" || nextStop === "stop"
        ? "progress"
        : nextStop === "ask_user"
          ? "warn"
          : nextStop === "max_steps"
            ? "error"
            : "info";
    out.push({
      text: `Stop reason ${prevStop ?? "none"} -> ${nextStop ?? "none"}`,
      tone,
    });
  }

  const prevStep = typeof prev?.activeStep === "string" ? prev.activeStep : null;
  const nextStep = typeof next.activeStep === "string" ? next.activeStep : null;
  if (prevStep !== nextStep) {
    out.push({
      text: `Active step ${prevStep ?? "none"} -> ${nextStep ?? "none"}`,
      tone: "info",
    });
  }

  const prevPlan = asObject(prev?.plan ?? null);
  const nextPlan = asObject(next.plan ?? null);
  if (!prevPlan && nextPlan) {
    out.push({ text: "Plan initialized", tone: "progress" });
  } else if (prevPlan && nextPlan) {
    const prevOutline = asArray(prevPlan.final_response_outline);
    const nextOutline = asArray(nextPlan.final_response_outline);
    if (prevOutline.length !== nextOutline.length) {
      out.push({
        text: `Final response outline ${prevOutline.length} -> ${nextOutline.length} bullets`,
        tone: nextOutline.length >= prevOutline.length ? "progress" : "warn",
      });
    }
    const prevMissing = asArray(prevPlan.missing_information);
    const nextMissing = asArray(nextPlan.missing_information);
    if (prevMissing.length !== nextMissing.length) {
      out.push({
        text: `Missing-information list ${prevMissing.length} -> ${nextMissing.length}`,
        tone: nextMissing.length < prevMissing.length ? "progress" : "warn",
      });
    }
  }

  // fallback if key-changed but no semantic summary was inferred
  if (out.length === 0 && diffs.length > 0) {
    out.push({ text: `${diffs.length} state fields changed`, tone: "info" });
  }
  return out;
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
        stateSnapshot: asObject(asObject(o.detail)?.state ?? null),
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
        stateSnapshot: asObject(o.state ?? null),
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
      <div className="obs-trajectory__legend" aria-label="Semantic change legend">
        <span className="obs-trajectory__legendItem">
          <span className="obs-trajectory__semanticBadge obs-trajectory__semanticBadge--progress">
            progress
          </span>
          expected progress
        </span>
        <span className="obs-trajectory__legendItem">
          <span className="obs-trajectory__semanticBadge obs-trajectory__semanticBadge--warn">
            warn
          </span>
          needs attention
        </span>
        <span className="obs-trajectory__legendItem">
          <span className="obs-trajectory__semanticBadge obs-trajectory__semanticBadge--error">
            error
          </span>
          failure / risk
        </span>
        <span className="obs-trajectory__legendItem">
          <span className="obs-trajectory__semanticBadge obs-trajectory__semanticBadge--info">
            info
          </span>
          neutral context
        </span>
      </div>
      {items.length === 0 ? (
        <p className="obs-trajectory__empty">No detailed trajectory rows available.</p>
      ) : (
        <ol className="obs-trajectory__list">
          {items.map((item, idx) => {
            const prevWithState = [...items]
              .slice(0, idx)
              .reverse()
              .find((x) => x.stateSnapshot);
            const diffs = stateDiff(
              prevWithState?.stateSnapshot ?? null,
              item.stateSnapshot ?? null,
            );
            const semantic = semanticDiffSummaries(
              prevWithState?.stateSnapshot ?? null,
              item.stateSnapshot ?? null,
              diffs,
            );
            return (
              <li key={`${item.ts}-${idx}`} className="obs-trajectory__item">
                <div className="obs-trajectory__meta">
                  <span className="obs-trajectory__ts">{item.ts}</span>
                  <span className="obs-trajectory__name">{item.title}</span>
                  {item.subtitle ? (
                    <span className="obs-trajectory__sub">{item.subtitle}</span>
                  ) : null}
                </div>
                {diffs.length > 0 ? (
                  <div className="obs-trajectory__diff">
                    <div className="obs-trajectory__diffTitle">
                      State changes ({diffs.length})
                    </div>
                    {semantic.length > 0 ? (
                      <ul className="obs-trajectory__semanticList">
                        {semantic.map((s, si) => (
                          <li
                            key={`${idx}-sem-${si}`}
                            className={`obs-trajectory__semanticItem obs-trajectory__semanticItem--${s.tone}`}
                          >
                            <span className="obs-trajectory__semanticBadge">
                              {s.tone}
                            </span>{" "}
                            {s.text}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    <ul className="obs-trajectory__diffList">
                      {diffs.slice(0, 8).map((d) => (
                        <li key={d.key} className="obs-trajectory__diffItem">
                          <span className="obs-trajectory__diffKey">{d.key}</span>
                          <span className="obs-trajectory__diffArrow">changed</span>
                        </li>
                      ))}
                    </ul>
                    <JsonCollapse
                      data={diffs}
                      label={`state_diff_${idx}`}
                      defaultOpen={false}
                    />
                  </div>
                ) : null}
                <JsonCollapse
                  data={item.payload}
                  label={`event_${idx}`}
                  defaultOpen={idx < 3}
                />
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

