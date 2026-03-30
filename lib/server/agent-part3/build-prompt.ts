import type { AgentStatePart3 } from "@/lib/server/agent-part3/types";
import type { PromptAgentKeyPart3 } from "@/lib/server/agent-part3/prompts/registry";
import { getActivePromptTemplatePart3 } from "@/lib/server/agent-part3/prompts/registry";

export type BuildPromptInputPart3 = {
  agentId: PromptAgentKeyPart3;
  state: AgentStatePart3;
  proceduralMemoryText?: string;
  companyNameById?: Record<string, string>;
  timeWindowUtc?: { start: string; end: string; label?: string };
  tcrcIndex?: Array<{ id: string; summary: string }>;
  referralResolution?: {
    referentId: string;
    confidence?: number;
    explanation?: string;
  };
};

export type BuiltPromptPart3 = {
  agentId: PromptAgentKeyPart3;
  promptVersion: string;
  systemPrompt: string;
  userPrompt: string;
};

function formatScopeLine(
  companyId: string,
  companyNameById: Record<string, string>,
): string {
  const name = companyNameById[companyId];
  return name ? `- ${companyId} (${name})` : `- ${companyId}`;
}

function buildRuntimeBlockPart3(input: BuildPromptInputPart3): string {
  const { state } = input;
  const scopeLines =
    state.sessionCompanyScope.length === 0
      ? ["- <empty>"]
      : state.sessionCompanyScope.map((id) =>
          formatScopeLine(id, input.companyNameById ?? {}),
        );

  const tcrcLines =
    (input.tcrcIndex ?? []).length === 0
      ? ["- <none>"]
      : (input.tcrcIndex ?? []).map((e) => `- ${e.id}: ${e.summary}`);

  const timeWindowLines = input.timeWindowUtc
    ? [
        `- start: ${input.timeWindowUtc.start}`,
        `- end: ${input.timeWindowUtc.end}`,
        `- label: ${input.timeWindowUtc.label ?? "n/a"}`,
      ]
    : ["- <none>"];

  const referralLines = input.referralResolution
    ? [
        `- referent_id: ${input.referralResolution.referentId}`,
        `- confidence: ${input.referralResolution.confidence ?? "n/a"}`,
        `- explanation: ${input.referralResolution.explanation ?? "n/a"}`,
      ]
    : ["- <none>"];

  const recentTurnLines =
    (state.recentTurns ?? []).length === 0
      ? ["- <none>"]
      : (state.recentTurns ?? []).map(
          (t) =>
            `- ${t.ts} | user: ${t.user_summary} | assistant: ${t.assistant_summary}`,
        );

  const sessionSummaryLine = state.sessionSummary
    ? `- ${state.sessionSummary.summary_text}`
    : "- <none>";

  const semanticLines =
    (state.semanticMemoryHits ?? []).length === 0
      ? ["- <none>"]
      : (state.semanticMemoryHits ?? []).map(
          (h) => `- ${h.fact} (confidence=${h.confidence})`,
        );

  return `
[Runtime Context — Part 3]
request_id: ${state.requestId}
session_id: ${state.sessionId ?? "<missing>"}
turn_id: ${state.turnId}
now_ts: ${state.nowTs}
system_type: ${state.systemType}

session_company_scope:
${scopeLines.join("\n")}

time_window_utc:
${timeWindowLines.join("\n")}

tcrc_index:
${tcrcLines.join("\n")}

referral_resolution:
${referralLines.join("\n")}

recent_turn_summaries:
${recentTurnLines.join("\n")}

session_summary:
${sessionSummaryLine}

semantic_memory_hits:
${semanticLines.join("\n")}
`.trim();
}

export function buildAgentPromptPart3(input: BuildPromptInputPart3): BuiltPromptPart3 {
  const template = getActivePromptTemplatePart3(input.agentId);
  const runtimeBlock = buildRuntimeBlockPart3(input);
  const proceduralBlock = input.proceduralMemoryText
    ? `[Procedural Memory]\n${input.proceduralMemoryText}`
    : "[Procedural Memory]\n<none>";
  const domainPackBlock = template.domainPack
    ? `[Domain Pack]\n${template.domainPack}`
    : "[Domain Pack]\n<none>";

  const systemPrompt = [
    template.skeleton,
    "",
    domainPackBlock,
    "",
    proceduralBlock,
  ].join("\n");

  const userPrompt = `
${runtimeBlock}

[User Query]
text: ${input.state.userQuery.text}
ts: ${input.state.userQuery.ts}

[Clarified Intent]
${input.state.clarifiedIntent ? JSON.stringify(input.state.clarifiedIntent, null, 2) : "<none>"}
`.trim();

  return {
    agentId: input.agentId,
    promptVersion: template.version,
    systemPrompt,
    userPrompt,
  };
}
