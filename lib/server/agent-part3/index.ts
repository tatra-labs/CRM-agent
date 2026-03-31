export * from "@/lib/server/agent-part3/types";
export * from "@/lib/server/agent-part3/tools";
export * from "@/lib/server/agent-part3/repositories";
export { AnthropicClientPart3 } from "@/lib/server/agent-part3/llm/anthropic-client";
export type {
  AnthropicTextResponsePart3,
  CreateMessageInputPart3,
} from "@/lib/server/agent-part3/llm/anthropic-client";
export { buildAgentPromptPart3 } from "@/lib/server/agent-part3/build-prompt";
export type { BuiltPromptPart3, BuildPromptInputPart3 } from "@/lib/server/agent-part3/build-prompt";
export {
  getActivePromptTemplatePart3,
  listPromptTemplatesPart3,
} from "@/lib/server/agent-part3/prompts/registry";
export type { PromptAgentKeyPart3, PromptTemplatePart3 } from "@/lib/server/agent-part3/prompts/registry";
export { SUPERVISOR_PROCEDURAL_MEMORY_PART3_V1 } from "@/lib/server/agent-part3/prompts/procedural-supervisor";
export { evaluateSufficiencyPart3 } from "@/lib/server/agent-part3/sufficiency";
export type {
  FulfilledSourcePart3,
  SufficiencyInputPart3,
  SufficiencyResultPart3,
} from "@/lib/server/agent-part3/sufficiency";
export {
  dispatchChildPart3,
  mergePlanPart3,
  resolveChildTargetPart3,
} from "@/lib/server/agent-part3/dispatcher";
export type {
  DispatchChildPart3Input,
  SupervisorChildDepsPart3,
  TcrcManagementChildResultPart3,
} from "@/lib/server/agent-part3/dispatcher";
export {
  runSupervisorTurnPart3,
} from "@/lib/server/agent-part3/supervisor";
export type {
  SupervisorDecideContextPart3,
  SupervisorLoopDepsPart3,
  SupervisorLoopOptionsPart3,
  SupervisorStepEventPart3,
} from "@/lib/server/agent-part3/supervisor";
export { TcrcServicePart3 } from "@/lib/server/agent-part3/tcrc-service";
export { summarizeTabularResultPart3 } from "@/lib/server/agent-part3/summarize-tool-result";
export { extractFirstJsonObjectPart3 } from "@/lib/server/agent-part3/parse-model-json";
export * from "@/lib/server/agent-part3/agents";
export {
  buildTemporalContextFromUserText,
  inferTimeWindowUtcForAgentStatePart3,
} from "@/lib/server/agent-part3/time/temporal-context";
export type {
  BuildTemporalContextInput,
  TemporalContext,
} from "@/lib/server/agent-part3/time/temporal-context";
export {
  applyMemoryPackToAgentState,
  DEFAULT_PROCEDURAL_MEMORY_NAME,
  loadMemoryPackForAgentTurn,
} from "@/lib/server/agent-part3/memory/loader";
export type { MemoryPackPart3 } from "@/lib/server/agent-part3/memory/loader";
export {
  runSessionSummaryPipelineIfNeeded,
  shouldRunSessionSummaryJob,
} from "@/lib/server/agent-part3/memory/session-summary";
export type { RunSessionSummaryPipelineResult } from "@/lib/server/agent-part3/memory/session-summary";
export { runSemanticExtractionAfterSummary } from "@/lib/server/agent-part3/memory/semantic-extract";
export {
  insertAgentStepEvent,
  insertAgentToolDeadLetter,
  persistAgentTurnObservability,
} from "@/lib/server/agent-part3/repositories/agent-phase10-repository";
export type {
  InsertAgentStepEventInput,
  SupervisorLlmSpanPart3,
} from "@/lib/server/agent-part3/repositories/agent-phase10-repository";
export { createPart3ChildRunners } from "@/lib/server/agent-part3/child-runners";
export { runSupervisorDecisionLlmPart3 } from "@/lib/server/agent-part3/supervisor-llm";
export { runChatPart3 } from "@/lib/server/agent-part3/run-chat-part3";
export type { RunChatPart3Input } from "@/lib/server/agent-part3/run-chat-part3";
export {
  createPart3ToolAdapters,
  type CreatePart3ToolAdaptersInput,
  type Part3ToolCallLogEntry,
} from "@/lib/server/agent-part3/part3-tool-adapters";
