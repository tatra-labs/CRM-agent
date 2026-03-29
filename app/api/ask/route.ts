import { NextResponse } from "next/server";
import { z } from "zod";

import { resolveAuth } from "@/lib/server/auth";
import { jsonError } from "@/lib/server/errors";
import { getPool } from "@/lib/server/db";
import { normalizeSessionCompanyScope } from "@/lib/server/session-scope";
import { buildPlaceholderTrace } from "@/lib/server/trace-stub";
import { elapsedMsSince } from "@/lib/server/timing";

import type { AskResponse } from "@/lib/types/api";

export const runtime = "nodejs";
export const maxDuration = 60;

const bodySchema = z.object({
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
  if (rawScope.length > 0 && !pool) {
    return jsonError(503, "SERVICE_UNAVAILABLE", "Database not configured");
  }

  let frozenScope: string[] = [];
  if (pool) {
    const client = await pool.connect();
    try {
      frozenScope = await normalizeSessionCompanyScope(client, rawScope);
    } finally {
      client.release();
    }
  }

  const trace = buildPlaceholderTrace(
    elapsedMsSince(started),
    frozenScope,
  );

  const body: AskResponse = {
    answer: {
      type: "stub",
      not_implemented: true,
      message: "Ask agent not configured for this deployment.",
    },
    evidence_summary:
      "No retrieval or LLM run in backend-only phase (see plan/backend_plan.md §8).",
    trace,
    ui_payload: null,
    meta: { not_implemented: true },
  };

  return NextResponse.json(body);
}
