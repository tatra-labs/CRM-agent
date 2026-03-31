import type { PoolClient } from "pg";

import {
  getChatSessionScope,
  insertChatSession,
} from "@/lib/server/chat-sessions-repository";
import {
  normalizeSessionCompanyScope,
  scopeArraysEqual,
} from "@/lib/server/session-scope";

export type ResolveFrozenScopeOk = { ok: true; frozenScope: string[] };
export type ResolveFrozenScopeErr = {
  ok: false;
  status: number;
  code: string;
  message: string;
};

/**
 * Normalizes request scope, loads or creates `chat_sessions` row, returns frozen UUID list.
 * Shared by `POST /api/chat` and `POST /api/chat/stream`.
 */
export async function resolveFrozenChatSessionScope(
  client: PoolClient,
  input: {
    sessionId: string;
    scopeFromBody: string[] | undefined;
  },
): Promise<ResolveFrozenScopeOk | ResolveFrozenScopeErr> {
  const normalizedRequest =
    input.scopeFromBody !== undefined
      ? await normalizeSessionCompanyScope(client, input.scopeFromBody)
      : null;

  let stored = await getChatSessionScope(client, input.sessionId);

  if (stored === null) {
    const toStore =
      normalizedRequest !== null
        ? normalizedRequest
        : await normalizeSessionCompanyScope(client, []);
    const ins = await insertChatSession(client, input.sessionId, toStore);
    if (ins === "already_exists") {
      stored = await getChatSessionScope(client, input.sessionId);
      if (
        stored !== null &&
        normalizedRequest !== null &&
        !scopeArraysEqual(stored, normalizedRequest)
      ) {
        return {
          ok: false,
          status: 409,
          code: "SCOPE_MISMATCH",
          message:
            "session_company_scope does not match the frozen scope for this session",
        };
      }
      return { ok: true, frozenScope: stored ?? toStore };
    }
    return { ok: true, frozenScope: toStore };
  }

  if (normalizedRequest !== null) {
    if (!scopeArraysEqual(stored, normalizedRequest)) {
      return {
        ok: false,
        status: 409,
        code: "SCOPE_MISMATCH",
        message:
          "session_company_scope must match the value stored for this session",
      };
    }
  }
  return { ok: true, frozenScope: stored };
}
