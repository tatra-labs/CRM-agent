import { SESSION_STORAGE_KEYS } from "@/lib/api/session-keys";

import type { AskResponse } from "@/lib/types/api";

const MAX_ITEMS = 40;

export type Agent1HistoryItem = {
  id: string;
  sessionId: string;
  at: string;
  question: string;
  response: AskResponse;
};

export function readAgent1History(): Agent1HistoryItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = sessionStorage.getItem(SESSION_STORAGE_KEYS.agent1History);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (x): x is Agent1HistoryItem =>
        x !== null &&
        typeof x === "object" &&
        typeof (x as Agent1HistoryItem).id === "string" &&
        typeof (x as Partial<Agent1HistoryItem>).sessionId === "string" &&
        typeof (x as Agent1HistoryItem).question === "string" &&
        typeof (x as Agent1HistoryItem).at === "string" &&
        (x as Agent1HistoryItem).response !== undefined,
    );
  } catch {
    return [];
  }
}

export function writeAgent1History(items: Agent1HistoryItem[]) {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(
      SESSION_STORAGE_KEYS.agent1History,
      JSON.stringify(items.slice(0, MAX_ITEMS)),
    );
  } catch {
    /* quota */
  }
}

export function prependAgent1History(
  item: Agent1HistoryItem,
  prev: Agent1HistoryItem[],
): Agent1HistoryItem[] {
  const next = [item, ...prev.filter((h) => h.id !== item.id)].slice(
    0,
    MAX_ITEMS,
  );
  writeAgent1History(next);
  return next;
}
