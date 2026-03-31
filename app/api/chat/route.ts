import { NextResponse } from "next/server";

import { resolveAuth } from "@/lib/server/auth";
import {
  getCachedChatResponse,
  setCachedChatResponse,
} from "@/lib/server/chat-idempotency";
import {
  getChatSessionScope,
  insertChatSession,
} from "@/lib/server/chat-sessions-repository";
import { jsonError } from "@/lib/server/errors";
import { getPool } from "@/lib/server/db";
import {
  normalizeSessionCompanyScope,
  scopeArraysEqual,
} from "@/lib/server/session-scope";
import { buildPlaceholderTrace } from "@/lib/server/trace-stub";
import { elapsedMsSince } from "@/lib/server/timing";
import { runChatPart3 } from "@/lib/server/agent-part3/run-chat-part3";
import { isAgentStatefulChatEnabled, isAnthropicApiKeyConfigured } from "@/lib/env";

import type { ChatResponse } from "@/lib/types/api";
import { chatRequestSchema } from "@/lib/types/api";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  const started = process.hrtime();
  const auth = await resolveAuth(request);
  if (!auth.ok) {
    return jsonError(auth.status, "UNAUTHORIZED", auth.message);
  }

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return jsonError(400, "VALIDATION", "Expected JSON body");
  }

  const parsed = chatRequestSchema.safeParse(json);
  if (!parsed.success) {
    return jsonError(400, "VALIDATION", "Invalid chat request");
  }

  const pool = getPool();
  if (!pool) {
    return jsonError(503, "SERVICE_UNAVAILABLE", "Database not configured");
  }

  const { session_id: sessionId } = parsed.data;
  const scopeFromBody = parsed.data.session_company_scope;
  const idempotencyKey =
    request.headers.get("idempotency-key") ?? request.headers.get("Idempotency-Key");

  const client = await pool.connect();
  let frozenScope: string[];
  try {
    const normalizedRequest =
      scopeFromBody !== undefined
        ? await normalizeSessionCompanyScope(client, scopeFromBody)
        : null;

    let stored = await getChatSessionScope(client, sessionId);

    if (stored === null) {
      const toStore =
        normalizedRequest !== null
          ? normalizedRequest
          : await normalizeSessionCompanyScope(client, []);
      const ins = await insertChatSession(client, sessionId, toStore);
      if (ins === "already_exists") {
        stored = await getChatSessionScope(client, sessionId);
        if (
          stored !== null &&
          normalizedRequest !== null &&
          !scopeArraysEqual(stored, normalizedRequest)
        ) {
          return jsonError(
            409,
            "SCOPE_MISMATCH",
            "session_company_scope does not match the frozen scope for this session",
          );
        }
        frozenScope = stored ?? toStore;
      } else {
        frozenScope = toStore;
      }
    } else {
      if (normalizedRequest !== null) {
        if (!scopeArraysEqual(stored, normalizedRequest)) {
          return jsonError(
            409,
            "SCOPE_MISMATCH",
            "session_company_scope must match the value stored for this session",
          );
        }
      }
      frozenScope = stored;
    }

    if (
      idempotencyKey &&
      isAgentStatefulChatEnabled() &&
      isAnthropicApiKeyConfigured()
    ) {
      const cached = getCachedChatResponse(sessionId, idempotencyKey.trim());
      if (cached) {
        return NextResponse.json(cached);
      }
    }

    if (isAgentStatefulChatEnabled() && isAnthropicApiKeyConfigured()) {
      try {
        const userMessageTs = parsed.data.client_ts
          ? new Date(parsed.data.client_ts)
          : new Date();
        const chatBody = await runChatPart3({
          pool,
          db: client,
          chatSessionId: sessionId,
          message: parsed.data.message,
          sessionCompanyScope: frozenScope,
          userMessageTs,
        });
        if (idempotencyKey) {
          setCachedChatResponse(sessionId, idempotencyKey.trim(), chatBody);
        }
        return NextResponse.json(chatBody);
      } catch (err) {
        if (err instanceof Error && err.message === "AGENT_SCOPE_MISMATCH") {
          return jsonError(
            409,
            "SCOPE_MISMATCH",
            "Agent session scope does not match the frozen chat scope",
          );
        }
        throw err;
      }
    }

    const trace = buildPlaceholderTrace(
      elapsedMsSince(started),
      frozenScope,
    );

    const body: ChatResponse = {
      session_id: sessionId,
      assistant_message:
        "Placeholder — multi-turn agent not configured for this deployment.",
      trace,
      ui_payload: null,
      referent_id: "ref_stub_placeholder",
      meta: { not_implemented: true },
    };

    return NextResponse.json(body);
  } finally {
    client.release();
  }
}
