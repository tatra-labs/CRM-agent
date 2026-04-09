import { NextResponse } from "next/server";
import { z } from "zod";

import { resolveAuth } from "@/lib/server/auth";
import { jsonError } from "@/lib/server/errors";
import { getPool } from "@/lib/server/db";
import { runAskPart2 } from "@/lib/server/agent-part2/run-ask-part2";
import { resolveFrozenChatSessionScope } from "@/lib/server/chat-session-scope";
import { normalizeSessionCompanyScope } from "@/lib/server/session-scope";
import { elapsedMsSince } from "@/lib/server/timing";

import type { AskResponse } from "@/lib/types/api";
import type { CompanyId } from "@/lib/types/api";

export const runtime = "nodejs";
export const maxDuration = 60;

const bodySchema = z.object({
  session_id: z.string().uuid().optional(),
  question: z.string().min(1),
  session_company_scope: z.array(z.string().uuid()).optional(),
});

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

  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return jsonError(400, "VALIDATION", "Invalid ask request");
  }

  const rawScope = parsed.data.session_company_scope ?? [];
  const pool = getPool();
  if ((rawScope.length > 0 || parsed.data.session_id) && !pool) {
    return jsonError(503, "SERVICE_UNAVAILABLE", "Database not configured");
  }

  let frozenScope: string[] = [];
  if (pool && parsed.data.session_id) {
    const client = await pool.connect();
    try {
      const resolved = await resolveFrozenChatSessionScope(client, {
        sessionId: parsed.data.session_id,
        scopeFromBody: parsed.data.session_company_scope,
      });
      if (!resolved.ok) {
        return jsonError(resolved.status, resolved.code, resolved.message);
      }
      frozenScope = resolved.frozenScope;
    } finally {
      client.release();
    }
  } else if (pool) {
    const client = await pool.connect();
    try {
      frozenScope = await normalizeSessionCompanyScope(client, rawScope);
    } finally {
      client.release();
    }
  }

  const body: AskResponse = await runAskPart2({
    question: parsed.data.question,
    sessionCompanyScope: frozenScope as CompanyId[],
  });

  const withLatency: AskResponse = {
    ...body,
    session_id: parsed.data.session_id,
    trace: body.trace
      ? {
          ...body.trace,
          latency_ms: elapsedMsSince(started),
        }
      : body.trace,
  };

  return NextResponse.json(withLatency);
}
