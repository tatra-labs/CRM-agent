import type { PoolClient } from "pg";
import { z } from "zod";

import { getActivePromptTemplatePart3 } from "@/lib/server/agent-part3/prompts/registry";
import { insertSemanticFacts } from "@/lib/server/agent-part3/repositories/agent-repository";
import { extractFirstJsonObjectPart3 } from "@/lib/server/agent-part3/parse-model-json";
import { AnthropicClientPart3 } from "@/lib/server/agent-part3/llm/anthropic-client";

const extractSchema = z.object({
  facts: z
    .array(
      z.object({
        fact: z.string().min(1),
        confidence: z.number().min(0).max(1),
        fact_type: z.string().optional(),
      }),
    )
    .max(24),
});

/**
 * Extract durable facts from a session checkpoint summary; persists to `semantic_memories`.
 * Embeddings optional later (pgvector); facts are hints only for prompts — never authoritative over tools.
 */
export async function runSemanticExtractionAfterSummary(
  client: PoolClient,
  input: {
    agentSessionId: string;
    sourceSummaryId: string;
    summaryText: string;
    anthropic: AnthropicClientPart3;
    correlationId: string;
  },
): Promise<{ inserted: number }> {
  const template = getActivePromptTemplatePart3("semantic_extractor");

  const res = await input.anthropic.createMessage({
    promptVersion: template.version,
    correlationId: input.correlationId,
    system: `${template.skeleton}

Output a single JSON object only:
{ "facts": [ { "fact": string, "confidence": number, "fact_type"?: string } ] }
Rules:
- Short, durable preferences or entity aliases; omit volatile numbers unless stable.
- Confidence 0..1. Max 24 facts.`,
    messages: [
      {
        role: "user",
        content: `Session summary (source_summary_id=${input.sourceSummaryId}):\n\n${input.summaryText}`,
      },
    ],
    maxTokens: 2000,
    temperature: 0,
  });

  let raw: unknown;
  try {
    raw = extractFirstJsonObjectPart3(res.text);
  } catch {
    return { inserted: 0 };
  }

  const parsed = extractSchema.safeParse(raw);
  if (!parsed.success) {
    return { inserted: 0 };
  }

  const facts = parsed.data.facts;
  if (facts.length === 0) {
    return { inserted: 0 };
  }

  const { ids } = await insertSemanticFacts(
    client,
    facts.map((f) => ({
      agentSessionId: input.agentSessionId,
      factText: f.fact,
      factType: f.fact_type,
      confidence: f.confidence,
      sourceSummaryId: input.sourceSummaryId,
      metadata: { prompt_version: template.version },
    })),
  );

  return { inserted: ids.length };
}
