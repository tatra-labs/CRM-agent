import { SESSION_STORAGE_KEYS } from "@/lib/api/session-keys";
import type { CompanyId } from "@/lib/types/api";

const LS_KEY = SESSION_STORAGE_KEYS.agent1Sessions;
const MAX_ITEMS = 50;

export type Agent1SessionMeta = {
  id: string;
  createdAt: string;
  lastActivityAt?: string;
  frozenScope?: CompanyId[];
  title?: string;
};

function safeParse(raw: string | null): Agent1SessionMeta[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (x): x is Agent1SessionMeta =>
          typeof x === "object" &&
          x !== null &&
          "id" in x &&
          typeof (x as Agent1SessionMeta).id === "string" &&
          "createdAt" in x &&
          typeof (x as Agent1SessionMeta).createdAt === "string",
      )
      .slice(0, MAX_ITEMS);
  } catch {
    return [];
  }
}

export function readAgent1Sessions(): Agent1SessionMeta[] {
  if (typeof window === "undefined") return [];
  return safeParse(localStorage.getItem(LS_KEY));
}

export function writeAgent1Sessions(sessions: Agent1SessionMeta[]): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(sessions.slice(0, MAX_ITEMS)));
  } catch {
    /* quota */
  }
}

export function upsertAgent1Session(
  next: Agent1SessionMeta,
  prev: Agent1SessionMeta[],
): Agent1SessionMeta[] {
  const rest = prev.filter((s) => s.id !== next.id);
  const merged: Agent1SessionMeta[] = [next, ...rest].slice(0, MAX_ITEMS);
  writeAgent1Sessions(merged);
  return merged;
}

export function prependNewAgent1Session(
  prev: Agent1SessionMeta[],
): { sessions: Agent1SessionMeta[]; id: string } {
  const id = crypto.randomUUID();
  const meta: Agent1SessionMeta = {
    id,
    createdAt: new Date().toISOString(),
  };
  const sessions = [meta, ...prev.filter((s) => s.id !== id)].slice(0, MAX_ITEMS);
  writeAgent1Sessions(sessions);
  return { sessions, id };
}
