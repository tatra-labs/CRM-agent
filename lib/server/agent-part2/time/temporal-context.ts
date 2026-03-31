import type { AgentStatePart2 } from "@/lib/server/agent-part2/types";

/**
 * Normalized UTC window for SQL/Cypher/clarifier prompts (Phase 6).
 * Boundaries use UTC calendar math; optional `sessionTimezone` affects labels only in v1.
 */
export type TemporalContext = {
  start: string;
  end: string;
  label: string;
};

export type BuildTemporalContextInput = {
  now: Date;
  userText: string;
  /** IANA name (e.g. America/Los_Angeles) — labels only in v1; boundaries stay UTC. */
  sessionTimezone?: string;
  /** Prior user message instant (ISO), for “since we last spoke” style phrases. */
  previousUserMessageTs?: string;
};

const SINCE_PREV =
  /\b(?:since\s+(?:we\s+)?last\s+(?:spoke|message|time)|since\s+last\s+message|since\s+previous\s+message)\b/i;
const LAST_WEEK = /\blast\s+week\b/i;
const PAST_QUARTER = /\b(?:past|last|previous)\s+quarter\b/i;
const Q_N = /\bq\s*([1-4])(?:\s*[,\s]\s*(\d{4}))?\b/i;

function startOfIsoWeekUtc(d: Date): Date {
  const day = d.getUTCDay();
  const mondayOffset = day === 0 ? -6 : 1 - day;
  const mid = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const monday = new Date(mid + mondayOffset * 86_400_000);
  monday.setUTCHours(0, 0, 0, 0);
  return monday;
}

function quarterRangeUtc(year: number, q: 1 | 2 | 3 | 4): TemporalContext {
  const starts = [0, 3, 6, 9];
  const lastDays = [31, 30, 30, 31];
  const startMonth = starts[q - 1];
  const endMonth = startMonth + 2;
  const lastDay = lastDays[q - 1];
  const start = new Date(Date.UTC(year, startMonth, 1, 0, 0, 0, 0));
  const end = new Date(Date.UTC(year, endMonth, lastDay, 23, 59, 59, 999));
  return {
    start: start.toISOString(),
    end: end.toISOString(),
    label: `Q${q} ${year} (UTC calendar)`,
  };
}

function currentQuarter(now: Date): 1 | 2 | 3 | 4 {
  const m = now.getUTCMonth();
  if (m < 3) return 1;
  if (m < 6) return 2;
  if (m < 9) return 3;
  return 4;
}

function pastQuarterRangeUtc(now: Date): TemporalContext {
  const cq = currentQuarter(now);
  const y = now.getUTCFullYear();
  if (cq === 1) {
    return quarterRangeUtc(y - 1, 4);
  }
  return quarterRangeUtc(y, (cq - 1) as 1 | 2 | 3 | 4);
}

/**
 * Deterministic phrase → UTC window. Returns null when no supported phrase matches
 * (callers show `<none>` in `time_window_utc`).
 */
export function buildTemporalContextFromUserText(
  input: BuildTemporalContextInput,
): TemporalContext | null {
  const text = input.userText;
  const tzNote = input.sessionTimezone ? ` [session_tz=${input.sessionTimezone}]` : "";

  if (SINCE_PREV.test(text)) {
    if (!input.previousUserMessageTs) return null;
    const start = new Date(input.previousUserMessageTs);
    const end = input.now;
    if (Number.isNaN(start.getTime())) return null;
    return {
      start: start.toISOString(),
      end: end.toISOString(),
      label: `since_previous_user_message${tzNote}`,
    };
  }

  if (PAST_QUARTER.test(text)) {
    const r = pastQuarterRangeUtc(input.now);
    return { ...r, label: `${r.label}${tzNote}` };
  }

  const qMatch = text.match(Q_N);
  if (qMatch) {
    const qn = Number(qMatch[1]) as 1 | 2 | 3 | 4;
    const year = qMatch[2] ? Number(qMatch[2]) : input.now.getUTCFullYear();
    const r = quarterRangeUtc(year, qn);
    return { ...r, label: `${r.label}${tzNote}` };
  }

  if (LAST_WEEK.test(text)) {
    const thisMonday = startOfIsoWeekUtc(input.now);
    const lastMonday = new Date(thisMonday.getTime() - 7 * 86_400_000);
    const lastSundayEnd = new Date(thisMonday.getTime() - 1);
    return {
      start: lastMonday.toISOString(),
      end: lastSundayEnd.toISOString(),
      label: `last_week (${lastMonday.toISOString().slice(0, 10)}..${lastSundayEnd.toISOString().slice(0, 10)} UTC)${tzNote}`,
    };
  }

  return null;
}

/** Same inputs as child prompts → same window (no per-agent fuzzy parsing). */
export function inferTimeWindowUtcForAgentStatePart2(
  state: AgentStatePart2,
): TemporalContext | null {
  return buildTemporalContextFromUserText({
    now: new Date(state.nowTs),
    userText: state.userQuery.text,
    sessionTimezone: state.sessionTimezone,
    previousUserMessageTs: state.previousUserMessageTs,
  });
}
