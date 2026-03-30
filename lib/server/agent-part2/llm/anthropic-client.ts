import { getAgentModel, getAnthropicApiKey } from "@/lib/env";

type AnthropicMessage = {
  role: "user" | "assistant";
  content: string;
};

export type CreateMessageInputPart2 = {
  messages: AnthropicMessage[];
  system?: string;
  model?: string;
  maxTokens?: number;
  temperature?: number;
  metadata?: Record<string, unknown>;
  promptVersion: string;
  correlationId: string;
  timeoutMs?: number;
  retries?: number;
};

export type AnthropicTextResponsePart2 = {
  id: string;
  model: string;
  stopReason?: string;
  text: string;
  usage?: {
    inputTokens?: number;
    outputTokens?: number;
  };
  promptVersion: string;
  correlationId: string;
};

type Logger = (event: {
  level: "info" | "warn" | "error";
  message: string;
  meta?: Record<string, unknown>;
}) => void;

const ANTHROPIC_API_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractText(content: unknown): string {
  if (!Array.isArray(content)) return "";
  return content
    .filter(
      (item): item is { type: string; text?: string } =>
        Boolean(item) && typeof item === "object",
    )
    .filter((item) => item.type === "text" && typeof item.text === "string")
    .map((item) => item.text ?? "")
    .join("\n");
}

/** Anthropic Messages API wrapper for Part 2 (stateless). No imports from agent-part3. */
export class AnthropicClientPart2 {
  constructor(private readonly logger?: Logger) {}

  async createMessage(
    input: CreateMessageInputPart2,
  ): Promise<AnthropicTextResponsePart2> {
    const apiKey = getAnthropicApiKey();
    const model = input.model ?? getAgentModel();
    const timeoutMs = input.timeoutMs ?? 30_000;
    const retries = input.retries ?? 2;

    let lastError: Error | null = null;

    for (let attempt = 0; attempt <= retries; attempt += 1) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const startedAt = Date.now();
        const response = await fetch(ANTHROPIC_API_URL, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-api-key": apiKey,
            "anthropic-version": ANTHROPIC_VERSION,
          },
          body: JSON.stringify({
            model,
            max_tokens: input.maxTokens ?? 1200,
            temperature: input.temperature ?? 0,
            system: input.system,
            messages: input.messages.map((m) => ({
              role: m.role,
              content: m.content,
            })),
            metadata: input.metadata,
          }),
          signal: controller.signal,
        });
        const elapsedMs = Date.now() - startedAt;
        const payload = (await response.json()) as Record<string, unknown>;

        if (!response.ok) {
          const status = response.status;
          const retryable = status === 429 || status >= 500;
          const err = new Error(
            `Anthropic request failed (${status}): ${JSON.stringify(payload)}`,
          );
          lastError = err;
          this.logger?.({
            level: retryable ? "warn" : "error",
            message: "anthropic_request_failed",
            meta: {
              status,
              elapsedMs,
              attempt,
              correlationId: input.correlationId,
              promptVersion: input.promptVersion,
            },
          });
          if (retryable && attempt < retries) {
            await sleep(250 * 2 ** attempt);
            continue;
          }
          throw err;
        }

        const text = extractText(payload.content);
        this.logger?.({
          level: "info",
          message: "anthropic_request_succeeded",
          meta: {
            elapsedMs,
            attempt,
            correlationId: input.correlationId,
            promptVersion: input.promptVersion,
            model,
          },
        });

        return {
          id: String(payload.id ?? ""),
          model: String(payload.model ?? model),
          stopReason:
            typeof payload.stop_reason === "string"
              ? payload.stop_reason
              : undefined,
          text,
          usage:
            payload.usage && typeof payload.usage === "object"
              ? {
                  inputTokens:
                    typeof (payload.usage as Record<string, unknown>)
                      .input_tokens === "number"
                      ? ((payload.usage as Record<string, unknown>)
                          .input_tokens as number)
                      : undefined,
                  outputTokens:
                    typeof (payload.usage as Record<string, unknown>)
                      .output_tokens === "number"
                      ? ((payload.usage as Record<string, unknown>)
                          .output_tokens as number)
                      : undefined,
                }
              : undefined,
          promptVersion: input.promptVersion,
          correlationId: input.correlationId,
        };
      } catch (error) {
        const err = error instanceof Error ? error : new Error(String(error));
        lastError = err;
        const isAbort = err.name === "AbortError";
        this.logger?.({
          level: attempt < retries ? "warn" : "error",
          message: isAbort ? "anthropic_request_timeout" : "anthropic_request_error",
          meta: {
            attempt,
            correlationId: input.correlationId,
            promptVersion: input.promptVersion,
            timeoutMs,
            error: err.message,
          },
        });
        if (attempt < retries) {
          await sleep(250 * 2 ** attempt);
          continue;
        }
      } finally {
        clearTimeout(timeout);
      }
    }

    throw lastError ?? new Error("Anthropic request failed");
  }
}
