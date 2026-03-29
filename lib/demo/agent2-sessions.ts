/**
 * Agent 2 sidebar session list — `plan/frontend_plan.md` §7.1 (localStorage).
 */
import { SESSION_STORAGE_KEYS } from "@/lib/api/session-keys";
import type { CompanyId } from "@/lib/types/api";

const LS_KEY = SESSION_STORAGE_KEYS.agent2Sessions;
const MAX_ITEMS = 50;

export type Agent2SessionMeta = {
  id: string;
  createdAt: string;
  lastActivityAt?: string;
  /** After first successful `POST /api/chat` — frozen scope for UI lock. */
  frozenScope?: CompanyId[];
  /** Short label (e.g. first user message). */
  title?: string;
};

function safeParse(raw: string | null): Agent2SessionMeta[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (x): x is Agent2SessionMeta =>
          typeof x === "object" &&
          x !== null &&
          "id" in x &&
          typeof (x as Agent2SessionMeta).id === "string" &&
          "createdAt" in x &&
          typeof (x as Agent2SessionMeta).createdAt === "string",
      )
      .slice(0, MAX_ITEMS);
  } catch {
    return [];
  }
}

export function readAgent2Sessions(): Agent2SessionMeta[] {
  if (typeof window === "undefined") return [];
  return safeParse(localStorage.getItem(LS_KEY));
}

export function writeAgent2Sessions(sessions: Agent2SessionMeta[]): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(sessions.slice(0, MAX_ITEMS)));
  } catch {
    /* quota */
  }
}

export function upsertAgent2Session(
  next: Agent2SessionMeta,
  prev: Agent2SessionMeta[],
): Agent2SessionMeta[] {
  const rest = prev.filter((s) => s.id !== next.id);
  const merged: Agent2SessionMeta[] = [next, ...rest].slice(0, MAX_ITEMS);
  writeAgent2Sessions(merged);
  return merged;
}

export function prependNewAgent2Session(
  prev: Agent2SessionMeta[],
): { sessions: Agent2SessionMeta[]; id: string } {
  const id = crypto.randomUUID();
  const meta: Agent2SessionMeta = {
    id,
    createdAt: new Date().toISOString(),
  };
  const sessions = [meta, ...prev.filter((s) => s.id !== id)].slice(0, MAX_ITEMS);
  writeAgent2Sessions(sessions);
  return { sessions, id };
}
