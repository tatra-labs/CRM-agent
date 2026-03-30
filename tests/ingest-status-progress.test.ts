import test from "node:test";
import assert from "node:assert/strict";

import {
  jobToStatusPayload,
  type IngestJobRecord,
} from "../lib/server/ingest-repository";

function baseJob(overrides: Partial<IngestJobRecord>): IngestJobRecord {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    company_id: "00000000-0000-4000-8000-000000000002",
    status: "queued",
    stage: null,
    filename: "x.csv",
    storage_path: "file:///tmp/x",
    rows_total: null,
    rows_processed: null,
    errors: [],
    warnings: [],
    table_metadata: null,
    field_status: null,
    mapping: null,
    human_review_required: false,
    attempt_count: 1,
    next_retry_at: null,
    last_error_code: null,
    created_at: new Date("2026-01-01T00:00:00Z"),
    updated_at: new Date("2026-01-01T00:00:00Z"),
    ...overrides,
  };
}

test("jobToStatusPayload queued has zero overall progress", () => {
  const p = jobToStatusPayload(baseJob({ status: "queued" }));
  assert.equal(p.overall_progress, 0);
});

test("jobToStatusPayload complete has full progress", () => {
  const p = jobToStatusPayload(
    baseJob({
      status: "complete",
      rows_total: 10,
      rows_processed: 10,
    }),
  );
  assert.equal(p.overall_progress, 1);
});

test("jobToStatusPayload load_relational scales by rows", () => {
  const p = jobToStatusPayload(
    baseJob({
      status: "processing",
      stage: "load_relational",
      rows_total: 100,
      rows_processed: 50,
    }),
  );
  assert.ok(
    (p.overall_progress ?? 0) > 0 && (p.overall_progress ?? 0) < 1,
    "mid-load should be strictly between 0 and 1",
  );
  assert.equal(p.stage_progress, 0.5);
});

test("jobToStatusPayload exposes observability when telemetry present", () => {
  const p = jobToStatusPayload(
    baseJob({
      status: "complete",
      table_metadata: {
        telemetry: {
          total_ms: 1200,
          source_rows: 5,
          mapped_rows: 5,
        },
      },
    }),
  );
  assert.ok(p.observability);
  assert.equal((p.observability as { total_ms?: number }).total_ms, 1200);
});
