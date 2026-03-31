import { z } from "zod";

// -----------------------------------------------------------------------------
// Errors (`doc/backend-design.md` §3.2)
// -----------------------------------------------------------------------------

export const apiErrorBodySchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.record(z.string(), z.unknown()).optional(),
  }),
});

export type ApiErrorBody = z.infer<typeof apiErrorBodySchema>;

// -----------------------------------------------------------------------------
// ToolResultDigest (`doc/agent-design.md` §3.2)
// -----------------------------------------------------------------------------

export const toolResultDigestSchema = z.object({
  tool: z.string(),
  arguments_summary: z.string().optional(),
  sql_fingerprint: z.string().optional(),
  row_count: z.number(),
  schema: z.array(z.string()).optional(),
  referent_id: z.string().optional(),
  sample_keys: z.array(z.string()).optional(),
  error: z.string().optional(),
});

export type ToolResultDigest = z.infer<typeof toolResultDigestSchema>;

// -----------------------------------------------------------------------------
// Companies (`doc/backend-design.md` §4.2b) — grows with ingest
// -----------------------------------------------------------------------------

/** Stable id for a logical company (CSV source). */
export const companyIdSchema = z.string().uuid();

export type CompanyId = z.infer<typeof companyIdSchema>;

export const companyRecordSchema = z.object({
  id: companyIdSchema,
  name: z.string(),
  created_at: z.string().optional(),
});

export type CompanyRecord = z.infer<typeof companyRecordSchema>;

export const companiesListResponseSchema = z.object({
  data: z.array(companyRecordSchema),
});

export type CompaniesListResponse = z.infer<typeof companiesListResponseSchema>;

// -----------------------------------------------------------------------------
// Trace envelope (`doc/backend-design.md` §3.3)
// -----------------------------------------------------------------------------

/** Subset of `CompanyId` frozen for the chat session / ask run (`doc/backend-design.md` §2.4). */
export const sessionCompanyScopeSchema = z.array(companyIdSchema);

export type SessionCompanyScope = z.infer<typeof sessionCompanyScopeSchema>;

export const traceEnvelopeSchema = z
  .object({
    trace_id: z.string(),
    tool_called: z.union([z.string(), z.array(z.string())]).optional(),
    context_retrieved: z.array(z.string()).optional(),
    memory_nodes_traversed: z.number().optional(),
    confidence: z.number().nullable().optional(),
    latency_ms: z.number().optional(),
    reasoning_summary: z.string().optional(),
    langfuse_url: z.string().nullable().optional(),
    digests: z.array(toolResultDigestSchema).optional(),
    /** Frozen scope for this chat session / ask run — Observation metadata. */
    session_company_scope: sessionCompanyScopeSchema.optional(),
  })
  .passthrough();

export type TraceEnvelope = z.infer<typeof traceEnvelopeSchema>;

// -----------------------------------------------------------------------------
// Accounts (`doc/backend-design.md` §4.2)
// -----------------------------------------------------------------------------

export const accountRowSchema = z
  .object({
    id: z.string(),
    /** Owning company display name (from `companies.name` via join). */
    company_name: z.string().optional(),
    account_name: z.string(),
    owner: z.string().nullable().optional(),
    rank: z.string().nullable().optional(),
    last_activity: z.string().nullable().optional(),
    state: z.string().nullable().optional(),
    segment: z.string().nullable().optional(),
    category: z.string().nullable().optional(),
    territory: z.string().nullable().optional(),
    extensions: z.record(z.string(), z.unknown()).optional(),
    ingest_job_id: z.string().nullable().optional(),
    field_metadata_snapshot: z.record(z.string(), z.unknown()).optional(),
    /**
     * When this row was first written to Postgres (load time). ISO 8601.
     * Distinct from `last_activity` (CRM / source field). `doc/design.md` §10.6 `created_at`.
     */
    created_at: z.string().optional(),
    /** Last update to this row in DB. ISO 8601. */
    updated_at: z.string().optional(),
    /** Source CSV filename from the ingest job (denormalized for reviewers). */
    source_filename: z.string().nullable().optional(),
  })
  .passthrough();

export type AccountRow = z.infer<typeof accountRowSchema>;

export const accountsListResponseSchema = z.object({
  data: z.array(accountRowSchema),
  meta: z.object({
    total: z.number(),
    limit: z.number(),
    offset: z.number(),
  }),
});

export type AccountsListResponse = z.infer<typeof accountsListResponseSchema>;

export const accountsQueryParamsSchema = z.object({
  /** Legacy demo filter — prefer `company_ids`. */
  company: z.enum(["a", "b", "all"]).optional(),
  /** Comma-separated company UUIDs (union) — `doc/backend-design.md` §4.2. */
  company_ids: z.string().optional(),
  companies: z.string().optional(),
  limit: z.coerce.number().int().positive().max(500).optional(),
  offset: z.coerce.number().int().min(0).optional(),
  state: z.string().optional(),
  rank: z.string().optional(),
});

export type AccountsQueryParams = z.infer<typeof accountsQueryParamsSchema>;

// -----------------------------------------------------------------------------
// Ingest (`doc/backend-design.md` §4.3)
// -----------------------------------------------------------------------------

export const ingestJobAcceptResponseSchema = z.object({
  job_id: z.string(),
  /** Reflects job row after inline worker, or `queued` when processing is async. */
  status: z.string(),
  message: z.string().optional(),
  /** `inline` = worker ran in this request; `async` = wait for cron / internal worker. */
  delivery_mode: z.enum(["inline", "async"]).optional(),
  /** Present when `delivery_mode` is `inline` — terminal or in-progress state after worker. */
  final_status: z.string().optional(),
  /** True when bytes + company matched an existing non-failed job — no new job or DB writes. */
  deduplicated: z.boolean().optional(),
});

export type IngestJobAcceptResponse = z.infer<
  typeof ingestJobAcceptResponseSchema
>;

export const ingestJobStatusSchema = z
  .object({
    job_id: z.string(),
    status: z.enum([
      "queued",
      "processing",
      "awaiting_review",
      "complete",
      "failed",
    ]),
    stage: z
      .enum(["analyze", "map", "load", "load_relational", "project_graph"])
      .nullable()
      .optional(),
    rows_total: z.number().optional(),
    rows_processed: z.number().optional(),
    stage_progress: z.number().min(0).max(1).optional(),
    overall_progress: z.number().min(0).max(1).optional(),
    stage_started_at: z.string().optional(),
    stage_updated_at: z.string().optional(),
    eta_seconds: z.number().int().nonnegative().optional(),
    errors: z.array(z.unknown()).optional(),
    warnings: z.array(z.unknown()).optional(),
    table_metadata: z.record(z.string(), z.unknown()).optional(),
    field_status: z.record(z.string(), z.unknown()).optional(),
    /** Phase 6: duplicate of `table_metadata.telemetry` (sanitized) for quick inspection. */
    observability: z.record(z.string(), z.unknown()).optional(),
  })
  .passthrough();

export type IngestJobStatus = z.infer<typeof ingestJobStatusSchema>;

export const ingestJobSummarySchema = z
  .object({
    job_id: z.string(),
    filename: z.string().optional(),
    status: z.string(),
    rows_loaded: z.number().optional(),
    created_at: z.string().optional(),
  })
  .passthrough();

export type IngestJobSummary = z.infer<typeof ingestJobSummarySchema>;

export const ingestListResponseSchema = z.object({
  data: z.array(ingestJobSummarySchema),
});

export type IngestListResponse = z.infer<typeof ingestListResponseSchema>;

export const ingestReviewReasonCodeSchema = z.enum([
  "LOW_CONFIDENCE_MAPPING",
  "AMBIGUOUS_TARGET_COLLISION",
  "MISSING_REQUIRED_FIELD",
  "UNSUPPORTED_FILE_SHAPE",
]);

export type IngestReviewReasonCode = z.infer<typeof ingestReviewReasonCodeSchema>;

export const ingestReviewPresetSchema = z.object({
  preset: z.enum(["company_a", "company_b"]),
});

export const ingestReviewColumnsSchema = z.object({
  columns: z
    .object({
      account_name: z.string().min(1),
      owner: z.string().min(1).optional(),
      rank: z.string().min(1).optional(),
      engagement_temperature: z.string().min(1).optional(),
      last_activity: z.string().min(1).optional(),
      state: z.string().min(1).optional(),
      segment: z.string().min(1).optional(),
      category: z.string().min(1).optional(),
      territory: z.string().min(1).optional(),
    })
    .strict(),
  extensions: z.record(z.string(), z.string().min(1)).optional(),
});

export const ingestRankConflictResolutionSchema = z.object({
  strategy: z.enum([
    "letter_primary_temperature_secondary",
    "temperature_primary",
    "custom_extension_only",
  ]),
  rank_column: z.string().min(1).optional(),
  engagement_temperature_column: z.string().min(1).optional(),
  extension_key: z.string().min(1).optional(),
});

export const ingestReviewMappingSchema = z.union([
  ingestReviewPresetSchema,
  ingestReviewColumnsSchema,
]);

export const ingestReviewBodySchema = z.object({
  mapping: ingestReviewMappingSchema,
  reason_code: ingestReviewReasonCodeSchema.optional(),
  conflict_resolution: z
    .object({
      rank: ingestRankConflictResolutionSchema.optional(),
    })
    .optional(),
  reviewer_notes: z.string().max(2000).optional(),
});

export type IngestReviewBody = z.infer<typeof ingestReviewBodySchema>;

// -----------------------------------------------------------------------------
// Ask / Chat (`doc/backend-design.md` §4.4–4.5)
// -----------------------------------------------------------------------------

export const askRequestSchema = z.object({
  session_id: z.string().uuid().optional(),
  question: z.string().min(1),
  session_company_scope: sessionCompanyScopeSchema.optional(),
});

export type AskRequest = z.infer<typeof askRequestSchema>;

export const askResponseSchema = z
  .object({
    session_id: z.string().uuid().optional(),
    answer: z.unknown(),
    evidence_summary: z.string().optional(),
    trace: traceEnvelopeSchema.optional(),
    ui_payload: z.unknown().nullable().optional(),
  })
  .passthrough();

export type AskResponse = z.infer<typeof askResponseSchema>;

export const chatRequestSchema = z.object({
  session_id: z.string().uuid(),
  message: z.string().min(1),
  session_company_scope: sessionCompanyScopeSchema.optional(),
  /** Optional client clock for `user_message_ts` (ISO 8601). */
  client_ts: z.string().datetime().optional(),
});

export type ChatRequest = z.infer<typeof chatRequestSchema>;

export const chatResponseSchema = z
  .object({
    session_id: z.string(),
    assistant_message: z.string(),
    trace: traceEnvelopeSchema.optional(),
    ui_payload: z.unknown().nullable().optional(),
    referent_id: z.string().optional(),
  })
  .passthrough();

export type ChatResponse = z.infer<typeof chatResponseSchema>;

export const chatMessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string(),
  created_at: z.string().optional(),
});

export type ChatMessage = z.infer<typeof chatMessageSchema>;

export const chatHistoryResponseSchema = z.object({
  session_id: z.string(),
  messages: z.array(chatMessageSchema),
  meta: z.object({
    turn_count: z.number(),
  }),
});

export type ChatHistoryResponse = z.infer<typeof chatHistoryResponseSchema>;

// -----------------------------------------------------------------------------
// Debug traces (`doc/backend-design.md` §4.6)
// -----------------------------------------------------------------------------

export const debugTraceDetailSchema = z
  .object({
    trace_id: z.string(),
    route: z.string().optional(),
    session_id: z.string().optional(),
    session_company_scope: sessionCompanyScopeSchema.optional(),
    started_at: z.string().optional(),
    total_latency_ms: z.number().optional(),
    langgraph: z.unknown().optional(),
    model_calls: z.unknown().optional(),
    tool_calls: z.unknown().optional(),
    statistics: z.unknown().optional(),
    final_response: z.unknown().optional(),
  })
  .passthrough();

export type DebugTraceDetail = z.infer<typeof debugTraceDetailSchema>;

export const debugTraceListResponseSchema = z
  .object({
    data: z.array(
      z
        .object({
          trace_id: z.string(),
          route: z.string().optional(),
          started_at: z.string().optional(),
          session_id: z.string().optional(),
          agent_session_id: z.string().optional(),
          system_type: z.string().optional(),
          turn_id: z.string().optional(),
          turn_index: z.number().optional(),
          user_message: z.string().optional(),
          final_status: z.string().optional(),
        })
        .passthrough(),
    ),
  })
  .passthrough();

export type DebugTraceListResponse = z.infer<typeof debugTraceListResponseSchema>;

// -----------------------------------------------------------------------------
// Graph (`doc/backend-design.md` §4.7)
// -----------------------------------------------------------------------------

export const graphStatsResponseSchema = z.record(z.string(), z.unknown());

export type GraphStatsResponse = z.infer<typeof graphStatsResponseSchema>;

export const graphQueryRequestSchema = z.object({
  template_id: z.string(),
  params: z.record(z.string(), z.unknown()).optional(),
});

export type GraphQueryRequest = z.infer<typeof graphQueryRequestSchema>;

// -----------------------------------------------------------------------------
// Health
// -----------------------------------------------------------------------------

export const healthResponseSchema = z.object({
  ok: z.boolean(),
  version: z.string().optional(),
  /** True when `DATABASE_URL` is set and a simple query succeeded. */
  database: z.boolean().optional(),
  /** Optional integration flags (`plan/backend_plan.md` §1 / §12). */
  anthropic_configured: z.boolean().optional(),
  neo4j_configured: z.boolean().optional(),
  redis_configured: z.boolean().optional(),
  langfuse_configured: z.boolean().optional(),
  /** Present when `GET /api/health?include=ingest` — non-secret ingestion rollout flags. */
  ingest: z
    .object({
      analyzer_enabled: z.boolean(),
      csv_parser_mode: z.enum(["sync", "stream"]),
      strict_review: z.boolean(),
    })
    .optional(),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;

// -----------------------------------------------------------------------------
// Helpers
// -----------------------------------------------------------------------------

export function getTraceIdFromEnvelope(
  trace: TraceEnvelope | undefined | null,
): string | undefined {
  return trace?.trace_id;
}
