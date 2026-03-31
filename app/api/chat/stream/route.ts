import { resolveAuth } from "@/lib/server/auth";
import {
  getCachedChatResponse,
  setCachedChatResponse,
} from "@/lib/server/chat-idempotency";
import { resolveFrozenChatSessionScope } from "@/lib/server/chat-session-scope";
import { jsonError } from "@/lib/server/errors";
import { getPool } from "@/lib/server/db";
import { runChatPart3 } from "@/lib/server/agent-part3/run-chat-part3";
import { isAgentStatefulChatEnabled, isAnthropicApiKeyConfigured } from "@/lib/env";

import { chatRequestSchema } from "@/lib/types/api";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * SSE wrapper: one `complete` event with the same JSON body as `POST /api/chat`.
 */
export async function POST(request: Request) {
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

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const client = await pool.connect();
      try {
        const scopeRes = await resolveFrozenChatSessionScope(client, {
          sessionId,
          scopeFromBody,
        });
        if (!scopeRes.ok) {
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({
                type: "error",
                status: scopeRes.status,
                code: scopeRes.code,
                message: scopeRes.message,
              })}\n\n`,
            ),
          );
          return;
        }
        const frozenScope = scopeRes.frozenScope;

        if (
          idempotencyKey &&
          isAgentStatefulChatEnabled() &&
          isAnthropicApiKeyConfigured()
        ) {
          const cached = getCachedChatResponse(sessionId, idempotencyKey.trim());
          if (cached) {
            controller.enqueue(
              encoder.encode(
                `data: ${JSON.stringify({ type: "complete", response: cached })}\n\n`,
              ),
            );
            return;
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
            controller.enqueue(
              encoder.encode(
                `data: ${JSON.stringify({ type: "complete", response: chatBody })}\n\n`,
              ),
            );
          } catch (err) {
            if (err instanceof Error && err.message === "AGENT_SCOPE_MISMATCH") {
              controller.enqueue(
                encoder.encode(
                  `data: ${JSON.stringify({
                    type: "error",
                    status: 409,
                    code: "SCOPE_MISMATCH",
                    message: "Agent session scope does not match the frozen chat scope",
                  })}\n\n`,
                ),
              );
            } else {
              const message = err instanceof Error ? err.message : String(err);
              controller.enqueue(
                encoder.encode(
                  `data: ${JSON.stringify({ type: "error", message })}\n\n`,
                ),
              );
            }
          }
        } else {
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({
                type: "error",
                message: "Stateful agent chat is not enabled for this deployment.",
              })}\n\n`,
            ),
          );
        }
      } finally {
        client.release();
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
