import type { ChatResponse } from "@/lib/types/api";

const TTL_MS = 60 * 60 * 1000;
const store = new Map<string, { at: number; body: ChatResponse }>();

function cacheKey(sessionId: string, idempotencyKey: string): string {
  return `${sessionId}:${idempotencyKey}`;
}

export function getCachedChatResponse(
  sessionId: string,
  idempotencyKey: string,
): ChatResponse | null {
  const k = cacheKey(sessionId, idempotencyKey);
  const row = store.get(k);
  if (!row) return null;
  if (Date.now() - row.at > TTL_MS) {
    store.delete(k);
    return null;
  }
  return row.body;
}

export function setCachedChatResponse(
  sessionId: string,
  idempotencyKey: string,
  body: ChatResponse,
): void {
  store.set(cacheKey(sessionId, idempotencyKey), { at: Date.now(), body });
}
