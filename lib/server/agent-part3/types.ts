import { z } from "zod";

import { companyIdSchema, sessionCompanyScopeSchema } from "@/lib/types/api";

/**
 * Part 3 (stateful) — JSON contracts only. No imports from `agent-part2/`.
 * @see plan/agent_plan.md Phase 0
 */

export const agentSystemTypePart3Schema = z.literal("stateful_v2");
export type AgentSystemTypePart3 = z.infer<typeof agentSystemTypePart3Schema>;

export const agentIdSchema = z.enum([
  "supervisor",
  "question_clarifying",
  "sql_querying",
  "cypher_querying",
  "referral",
  "tcrc_management",
]);
export type AgentId = z.infer<typeof agentIdSchema>;

export const toolNameSchema = z.enum([
  "execute_sql_read_only",
  "execute_cypher_read_only",
  "internet_search",
  "tcrc_add",
  "tcrc_get",
  "tcrc_list_ops",
]);
export type ToolName = z.infer<typeof toolNameSchema>;

export const userQuerySchema = z.object({
  text: z.string().min(1),
  ts: z.string().datetime(),
});
export type UserQuery = z.infer<typeof userQuerySchema>;

export const clarifiedIntentSchema = z.object({
  objective: z.string().min(1),
  constraints: z.array(z.string()).default([]),
  required_sources: z.array(z.enum(["sql", "cypher", "web"])).default([]),
  decomposed_questions: z.array(z.string()).default([]),
  time_window_hint: z.string().optional(),
  ambiguity_detected: z.boolean().default(false),
  clarification_question: z.string().optional(),
});
export type ClarifiedIntent = z.infer<typeof clarifiedIntentSchema>;

export const supervisorDecisionSchema = z.object({
  next_action: z.enum([
    "call_child",
    "invoke_tool",
    "ask_user",
    "finalize",
    "stop",
  ]),
  next_child: agentIdSchema.optional(),
  tool_name: toolNameSchema.optional(),
  rationale: z.string().min(1),
  step_goal: z.string().optional(),
  missing_information: z.array(z.string()).default([]),
  needs_more_data: z.boolean().default(false),
  final_response_outline: z.array(z.string()).optional(),
});
export type SupervisorDecision = z.infer<typeof supervisorDecisionSchema>;

export const toolCallSummarySchema = z.object({
  intent: z.string().min(1),
  stats: z
    .object({
      row_count: z.number().int().nonnegative(),
      elapsed_ms: z.number().int().nonnegative().optional(),
    })
    .passthrough(),
  highlights: z.array(z.string()).default([]),
  limitations: z.array(z.string()).default([]),
});
export type ToolCallSummary = z.infer<typeof toolCallSummarySchema>;

/** UUID rows from Postgres TCRC or `R…` tokens when bridged from tooling. */
export const tcrcResultIdSchema = z.union([
  z.string().uuid(),
  z.string().regex(/^R[0-9a-z_-]+$/i),
]);
export type TcrcResultId = z.infer<typeof tcrcResultIdSchema>;

export const sqlAgentResultSchema = z.object({
  tool: z.literal("execute_sql_read_only"),
  query: z.string().min(1),
  parameters: z.array(z.unknown()).default([]),
  row_count: z.number().int().nonnegative(),
  result_preview: z.array(z.record(z.string(), z.unknown())).default([]),
  summary: toolCallSummarySchema,
  tcrc_result_id: tcrcResultIdSchema.optional(),
  error: z.string().optional(),
});
export type SqlAgentResult = z.infer<typeof sqlAgentResultSchema>;

export const cypherAgentResultSchema = z.object({
  tool: z.literal("execute_cypher_read_only"),
  query: z.string().min(1),
  parameters: z.record(z.string(), z.unknown()).default({}),
  row_count: z.number().int().nonnegative(),
  result_preview: z.array(z.record(z.string(), z.unknown())).default([]),
  summary: toolCallSummarySchema,
  tcrc_result_id: tcrcResultIdSchema.optional(),
  error: z.string().optional(),
});
export type CypherAgentResult = z.infer<typeof cypherAgentResultSchema>;

export const referralResultSchema = z.object({
  resolved: z.boolean(),
  referent_type: z.enum(["tool_result", "message"]).optional(),
  referent_id: z.string().optional(),
  confidence: z.number().min(0).max(1).optional(),
  explanation: z.string().optional(),
});
export type ReferralResult = z.infer<typeof referralResultSchema>;

export const tcrcAddPayloadSchema = z.object({
  session_id: z.string().uuid(),
  turn_id: z.string().uuid(),
  source_tool_call_id: z.string().uuid().optional(),
  scope_company_ids: sessionCompanyScopeSchema,
  raw_result: z.unknown(),
  summary: toolCallSummarySchema,
});
export type TcrcAddPayload = z.infer<typeof tcrcAddPayloadSchema>;

export const tcrcManagementOpSchema = z.object({
  op: z.enum(["filter", "project", "union", "aggregate"]),
  input_result_ids: z.array(tcrcResultIdSchema).min(1),
  output_result_id: tcrcResultIdSchema.optional(),
  spec: z.record(z.string(), z.unknown()),
});
export type TcrcManagementOp = z.infer<typeof tcrcManagementOpSchema>;

export const turnSummarySchema = z.object({
  turn_id: z.string().uuid(),
  user_summary: z.string().min(1),
  assistant_summary: z.string().min(1),
  ts: z.string().datetime(),
});
export type TurnSummary = z.infer<typeof turnSummarySchema>;

export const sessionSummarySchema = z.object({
  summary_id: z.string().uuid(),
  session_id: z.string().uuid(),
  summary_text: z.string().min(1),
  turn_count_covered: z.number().int().positive(),
  created_at: z.string().datetime(),
});
export type SessionSummary = z.infer<typeof sessionSummarySchema>;

export const semanticFactSchema = z.object({
  semantic_memory_id: z.string().uuid(),
  fact: z.string().min(1),
  confidence: z.number().min(0).max(1),
  source_summary_id: z.string().uuid().optional(),
});
export type SemanticFact = z.infer<typeof semanticFactSchema>;

/** Part 3 runtime envelope — full AgentState including memory and referral. */
export const agentStatePart3Schema = z.object({
  systemType: agentSystemTypePart3Schema,
  requestId: z.string().min(1),
  sessionId: z.string().uuid().optional(),
  turnId: z.string().uuid(),
  nowTs: z.string().datetime(),
  sessionTimezone: z.string().optional(),
  previousUserMessageTs: z.string().datetime().optional(),
  sessionCompanyScope: sessionCompanyScopeSchema,
  userQuery: userQuerySchema,
  clarifiedIntent: clarifiedIntentSchema.optional(),
  plan: z.record(z.string(), z.unknown()).optional(),
  activeStep: z.string().optional(),
  stopReason: z.string().optional(),
  toolCallResultCache: z.object({
    result_ids: z.array(tcrcResultIdSchema).default([]),
  }),
  referralCache: z
    .object({
      referent_id: z.string(),
      confidence: z.number().min(0).max(1).optional(),
    })
    .optional(),
  proceduralMemoryId: z.string().uuid().optional(),
  recentTurns: z.array(turnSummarySchema).optional(),
  sessionSummary: sessionSummarySchema.optional(),
  semanticMemoryHits: z.array(semanticFactSchema).optional(),
});
export type AgentStatePart3 = z.infer<typeof agentStatePart3Schema>;

export function serializeAgentStatePart3ForDebug(state: AgentStatePart3): string {
  return JSON.stringify(state, null, 2);
}

export function hasCompanyScope(state: Pick<AgentStatePart3, "sessionCompanyScope">): boolean {
  return state.sessionCompanyScope.length > 0;
}

export const companyIdArraySchema = z.array(companyIdSchema);
export type CompanyIdArray = z.infer<typeof companyIdArraySchema>;
