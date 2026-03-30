import test from "node:test";
import assert from "node:assert/strict";

import {
  buildConfidenceSummary,
  categorizeIngestWarnings,
  duplicateRowsInBatchCount,
  errorCodeToFailureCategory,
  IngestStageTimer,
  redactForIngestLog,
} from "../lib/server/ingest-telemetry";

test("errorCodeToFailureCategory maps storage and parse codes", () => {
  assert.equal(errorCodeToFailureCategory("INGEST_FILE_READ_FAILED"), "storage");
  assert.equal(errorCodeToFailureCategory("INGEST_PARSE_FAILED"), "parse");
  assert.equal(errorCodeToFailureCategory("INGEST_LOAD_FAILED"), "relational");
});

test("categorizeIngestWarnings buckets graph vs optional Neo4j skip", () => {
  const w = categorizeIngestWarnings([
    { message: "Neo4j not configured (NEO4J_* env); CRM subgraph projection skipped" },
    { message: "Neo4j CRM projection failed" },
  ]);
  assert.equal(w.optional_service_skipped, 1);
  assert.equal(w.graph_projection, 1);
});

test("duplicateRowsInBatchCount counts rows in a duplicate group", () => {
  const n = duplicateRowsInBatchCount([
    { duplicate_group_id: null },
    { duplicate_group_id: "g1" },
    { duplicate_group_id: "g1" },
  ]);
  assert.equal(n, 2);
});

test("buildConfidenceSummary aggregates mapping scores", () => {
  const summary = buildConfidenceSummary(
    {
      tatra: { account_name: "c1" },
      extensions: {},
      mappingRows: [
        {
          source_column: "c1",
          target_kind: "tatra",
          tatra_field: "account_name",
          extension_key: null,
          score_llm: null,
          score_fuzzy: 0,
          score_combined: 0.9,
          score_details: {},
          llm_rationale: null,
          requires_review: false,
          review_reasons: [],
        },
        {
          source_column: "c2",
          target_kind: "tatra",
          tatra_field: "owner",
          extension_key: null,
          score_llm: null,
          score_fuzzy: 0,
          score_combined: 0.5,
          score_details: {},
          llm_rationale: null,
          requires_review: true,
          review_reasons: [],
        },
      ],
      missingRequired: [],
      conflicts: [],
      reviewRequired: false,
      reviewReasons: [],
      fieldMetadata: [],
    },
    0.75,
  );
  assert.equal(summary.mapped_columns, 2);
  assert.equal(summary.below_threshold_count, 1);
  assert.ok(summary.avg_score > 0);
});

test("redactForIngestLog masks secret keys", () => {
  const out = redactForIngestLog({
    ok: true,
    api_key: "secret",
    nested: { password: "x" },
  }) as Record<string, unknown>;
  assert.equal(out.api_key, "[REDACTED]");
  assert.equal((out.nested as Record<string, unknown>).password, "[REDACTED]");
});

test("IngestStageTimer records sequential segments", () => {
  const t = new IngestStageTimer();
  t.tick("a");
  t.tick("b");
  assert.ok((t.stages_ms.a ?? 0) >= 0);
  assert.ok((t.stages_ms.b ?? 0) >= 0);
  assert.ok(t.totalMs() >= 0);
});
