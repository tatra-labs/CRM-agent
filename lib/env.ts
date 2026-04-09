/**
 * Central env accessors for server-side code (Route Handlers, server actions).
 * Values come from process.env — set via .env locally and Vercel env vars in production.
 *
 * Services: Anthropic, Supabase (Postgres), Neo4j Aura, Upstash Redis (see .env.example).
 */

function optional(name: string): string | undefined {
  const v = process.env[name];
  return v && v.length > 0 ? v : undefined;
}

function required(name: string): string {
  const v = process.env[name];
  if (!v) {
    throw new Error(
      `[env] Missing required environment variable: ${name}. See .env.example.`,
    );
  }
  return v;
}

/** Anthropic — used by all LLM / LangGraph agent paths. */
export function getAnthropicApiKey(): string {
  return required("ANTHROPIC_API_KEY");
}

/** True when `ANTHROPIC_API_KEY` is set (for health checks; agents may still be stubbed). */
export function isAnthropicApiKeyConfigured(): boolean {
  return Boolean(optional("ANTHROPIC_API_KEY"));
}

/** Default LLM id for Part 2 / Part 3 agent orchestration (`plan/agent_plan.md`, `doc/agent-design.md`). */
export function getAgentModel(): string {
  return optional("AGENT_MODEL") ?? "claude-opus-4-6";
}

/** Tavily API key for `internet_search` tool adapters. */
export function getTavilyApiKey(): string | undefined {
  return optional("TAVILY_API_KEY");
}

export function isTavilyConfigured(): boolean {
  return Boolean(getTavilyApiKey());
}

/** Embedding model id for Part 3 semantic memory; uses Anthropic API key when implemented. */
export function getEmbeddingConfig() {
  return {
    model: optional("EMBEDDING_MODEL"),
  };
}

/** Supabase — URL + keys for client/admin APIs; prefer DATABASE_URL for raw SQL from API routes. */
export function getSupabaseConfig() {
  return {
    url: optional("SUPABASE_URL"),
    anonKey: optional("SUPABASE_ANON_KEY"),
    serviceRoleKey: optional("SUPABASE_SERVICE_ROLE_KEY"),
  };
}

/** Postgres connection string (Supabase pooler or direct). Throws if unset. */
export function getDatabaseUrl(): string {
  return required("DATABASE_URL");
}

/** Safe for optional DB features (e.g. empty companies list when not configured). */
export function getOptionalDatabaseUrl(): string | undefined {
  return optional("DATABASE_URL");
}

export function isDatabaseConfigured(): boolean {
  return Boolean(optional("DATABASE_URL"));
}

/** Neo4j Aura — graph database (optional until graph routes are hit). */
export function isNeo4jConfigured(): boolean {
  return Boolean(
    optional("NEO4J_URI") && optional("NEO4J_USERNAME") && optional("NEO4J_PASSWORD"),
  );
}

/** Use when opening a Neo4j driver; throws if Aura vars are missing. */
export function getNeo4jConfig() {
  return {
    uri: required("NEO4J_URI"),
    username: required("NEO4J_USERNAME"),
    password: required("NEO4J_PASSWORD"),
    database: optional("NEO4J_DATABASE") ?? "neo4j",
    auraInstanceId: optional("AURA_INSTANCEID"),
    auraInstanceName: optional("AURA_INSTANCENAME"),
  };
}

/** Upstash Redis — REST client (@upstash/redis). */
export function getUpstashRedisConfig() {
  return {
    url: optional("UPSTASH_REDIS_REST_URL"),
    token: optional("UPSTASH_REDIS_REST_TOKEN"),
  };
}

/** Returns true if Upstash REST credentials are set (cache / rate-limit features can run). */
export function isUpstashRedisConfigured(): boolean {
  const { url, token } = getUpstashRedisConfig();
  return Boolean(url && token);
}

/** Langfuse — optional observability. */
export function getLangfuseConfig() {
  return {
    publicKey: optional("LANGFUSE_PUBLIC_KEY"),
    secretKey: optional("LANGFUSE_SECRET_KEY"),
    baseUrl: optional("LANGFUSE_BASE_URL") ?? "https://cloud.langfuse.com",
  };
}

export function isLangfuseConfigured(): boolean {
  const { publicKey, secretKey } = getLangfuseConfig();
  return Boolean(publicKey && secretKey);
}

/** Internal cron / worker authentication. */
export function getCronSecret(): string | undefined {
  return optional("CRON_SECRET");
}

/** Ingest storage backend config (Phase 2 durable storage). */
export function getIngestStorageConfig() {
  const backend = (optional("INGEST_STORAGE_BACKEND") ?? "local").toLowerCase();
  const deleteOnCompleteRaw = (optional("INGEST_DELETE_FILE_ON_COMPLETE") ?? "")
    .toLowerCase()
    .trim();
  return {
    backend: backend === "supabase" ? ("supabase" as const) : ("local" as const),
    bucket: optional("INGEST_STORAGE_BUCKET") ?? "ingest",
    prefix: optional("INGEST_STORAGE_PREFIX") ?? "tatra",
    deleteOnComplete:
      deleteOnCompleteRaw === "1" ||
      deleteOnCompleteRaw === "true" ||
      deleteOnCompleteRaw === "yes",
  };
}

/** Retention window for persisted ingest files (Phase 2 lifecycle cleanup). */
export function getIngestFileRetentionHours(): number {
  const raw = optional("INGEST_FILE_RETENTION_HOURS");
  if (!raw) return 24 * 7;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 1) return 24 * 7;
  return Math.floor(parsed);
}

/** Confidence threshold for auto-accepting analyzer mappings (Phase 3). */
export function getIngestMappingConfidenceThreshold(): number {
  const raw = optional("INGEST_MAPPING_CONFIDENCE_THRESHOLD");
  if (!raw) return 0.75;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return 0.75;
  if (parsed < 0.1) return 0.1;
  if (parsed > 0.99) return 0.99;
  return parsed;
}

export function getIngestWorkerMaxAttempts(): number {
  const raw = optional("INGEST_WORKER_MAX_ATTEMPTS");
  if (!raw) return 3;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 1) return 3;
  return Math.min(10, Math.floor(parsed));
}

export function getIngestWorkerBaseBackoffSeconds(): number {
  const raw = optional("INGEST_WORKER_RETRY_BASE_SECONDS");
  if (!raw) return 30;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 1) return 30;
  return Math.min(3600, Math.floor(parsed));
}

/** When true, status API may include extended telemetry fields from `table_metadata`. */
export function getIngestTelemetryVerbose(): boolean {
  const raw = optional("INGEST_TELEMETRY_VERBOSE");
  if (!raw) return false;
  const v = raw.toLowerCase().trim();
  return v === "1" || v === "true" || v === "yes";
}

/** Redact CSV cell values in structured ingest logs (not persisted metadata). */
export function getIngestLogRedactRowSamples(): boolean {
  const raw = optional("INGEST_LOG_REDACT_ROW_SAMPLES");
  if (!raw) return true;
  const v = raw.toLowerCase().trim();
  return v === "1" || v === "true" || v === "yes";
}

/** Phase 8: when false, unknown-schema jobs skip heuristic analysis and require HITL mapping. */
export function isIngestAnalyzerEnabled(): boolean {
  const raw = optional("INGEST_ANALYZER_ENABLED");
  if (raw === undefined) return true;
  const v = raw.toLowerCase().trim();
  return v === "1" || v === "true" || v === "yes";
}

/** Phase 8: `sync` (default) or `stream` — stream uses same in-memory parse until storage streams exist. */
export type IngestCsvParserMode = "sync" | "stream";

export function getIngestCsvParserMode(): IngestCsvParserMode {
  const raw = (optional("INGEST_CSV_PARSER_MODE") ?? "sync").toLowerCase().trim();
  if (raw === "stream") return "stream";
  return "sync";
}

/** Phase 8: force every analyzer run to require human review (even high-confidence mappings). */
export function isIngestStrictReviewEnabled(): boolean {
  const raw = optional("INGEST_STRICT_REVIEW");
  if (!raw) return false;
  const v = raw.toLowerCase().trim();
  return v === "1" || v === "true" || v === "yes";
}

/**
 * After `POST /api/ingest`, run the ingest worker on the same request so jobs do not
 * sit in `queued` until cron (local dev has no Vercel cron).
 * - Default: **true** when `NODE_ENV !== "production"`, else **false** (use cron or manual trigger).
 * - Override: `INGEST_AUTO_PROCESS_AFTER_UPLOAD=true|false`.
 */
export function shouldAutoProcessIngestAfterUpload(): boolean {
  const raw = optional("INGEST_AUTO_PROCESS_AFTER_UPLOAD");
  if (raw !== undefined) {
    const v = raw.toLowerCase().trim();
    if (v === "0" || v === "false" || v === "no") return false;
    if (v === "1" || v === "true" || v === "yes") return true;
  }
  return process.env.NODE_ENV !== "production";
}

function envTruthy(name: string): boolean {
  const raw = optional(name);
  if (!raw) return false;
  const v = raw.toLowerCase().trim();
  return v === "1" || v === "true" || v === "yes";
}

/** When unset, treated as true (safe rollout: opt-out with explicit false). */
function envTruthyDefaultTrue(name: string): boolean {
  const raw = optional(name);
  if (raw === undefined) return true;
  const v = raw.toLowerCase().trim();
  if (v === "0" || v === "false" || v === "no") return false;
  return true;
}

/**
 * Phase 9–10: stateful Part 3 chat (`POST /api/chat`). True when **`AGENT_STATEFUL_CHAT`** or
 * **`AGENT_SYSTEM_2`** is enabled. When false, the route returns the placeholder assistant message.
 */
export function isAgentStatefulChatEnabled(): boolean {
  const explicitStateful = optional("AGENT_STATEFUL_CHAT");
  const explicitSystem2 = optional("AGENT_SYSTEM_2");
  if (explicitStateful === undefined && explicitSystem2 === undefined) {
    return true;
  }
  return envTruthy("AGENT_STATEFUL_CHAT") || envTruthy("AGENT_SYSTEM_2");
}

/** Alias for rollout docs — same gate as `isAgentStatefulChatEnabled`. */
export function isAgentSystem2Enabled(): boolean {
  return isAgentStatefulChatEnabled();
}

/** Part 3 referral child + cache writes. Default on; set `REFERRAL_ENABLED=false` to disable. */
export function isReferralFeatureEnabled(): boolean {
  return envTruthyDefaultTrue("REFERRAL_ENABLED");
}

/** Semantic memory search + post-summary extraction. Default on; set `SEMANTIC_MEMORY_ENABLED=false` to disable without dropping tables. */
export function isSemanticMemoryEnabled(): boolean {
  return envTruthyDefaultTrue("SEMANTIC_MEMORY_ENABLED");
}

/** Neo4j / Cypher branch in Part 3 tool adapter. Default on; set `GRAPH_BRANCH_ENABLED=false` to SQL-only graph path. */
export function isGraphBranchEnabled(): boolean {
  return envTruthyDefaultTrue("GRAPH_BRANCH_ENABLED");
}
