import type { AgentStatePart2 } from "@/lib/server/agent-part2/types";
import type { PromptAgentKeyPart2 } from "@/lib/server/agent-part2/prompts/registry";
import { getActivePromptTemplatePart2 } from "@/lib/server/agent-part2/prompts/registry";

export type BuildPromptInputPart2 = {
  agentId: PromptAgentKeyPart2;
  state: AgentStatePart2;
  proceduralMemoryText?: string;
  companyNameById?: Record<string, string>;
  timeWindowUtc?: { start: string; end: string; label?: string };
  tcrcIndex?: Array<{ id: string; summary: string }>;
};

export type BuiltPromptPart2 = {
  agentId: PromptAgentKeyPart2;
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

function buildRuntimeBlockPart2(input: BuildPromptInputPart2): string {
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

  return `
[Runtime Context — Part 2]
request_id: ${state.requestId}
session_id: ${state.sessionId ?? "<single-request>"}
turn_id: ${state.turnId}
now_ts: ${state.nowTs}
system_type: ${state.systemType}

session_company_scope:
${scopeLines.join("\n")}

time_window_utc:
${timeWindowLines.join("\n")}

tcrc_index:
${tcrcLines.join("\n")}
`.trim();
}

export function buildAgentPromptPart2(input: BuildPromptInputPart2): BuiltPromptPart2 {
  const template = getActivePromptTemplatePart2(input.agentId);
  const runtimeBlock = buildRuntimeBlockPart2(input);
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
