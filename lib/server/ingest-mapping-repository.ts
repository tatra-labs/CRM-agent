import type { PoolClient } from "pg";

import type {
  IngestAnalyzerResult,
} from "@/lib/server/ingest-analyzer";
import type {
  CsvProfile,
  TatraColumnField,
} from "@/lib/server/ingest-csv";

type MappingRow = {
  source_column: string;
  target_kind: "tatra" | "extension" | "ignored";
  tatra_field: string | null;
  extension_key: string | null;
  score_combined: number;
};

const COMPANY_A_MAPPINGS: MappingRow[] = [
  { source_column: "Account Name", target_kind: "tatra", tatra_field: "account_name", extension_key: null, score_combined: 1 },
  { source_column: "Account Owner", target_kind: "tatra", tatra_field: "owner", extension_key: null, score_combined: 1 },
  { source_column: "Rating", target_kind: "tatra", tatra_field: "engagement_temperature", extension_key: null, score_combined: 1 },
  { source_column: "Last Activity", target_kind: "tatra", tatra_field: "last_activity", extension_key: null, score_combined: 1 },
  { source_column: "State", target_kind: "tatra", tatra_field: "state", extension_key: null, score_combined: 1 },
  { source_column: "Account Rank", target_kind: "tatra", tatra_field: "rank", extension_key: null, score_combined: 1 },
  { source_column: "Segment", target_kind: "tatra", tatra_field: "segment", extension_key: null, score_combined: 1 },
  { source_column: "Category", target_kind: "tatra", tatra_field: "category", extension_key: null, score_combined: 1 },
  { source_column: "Region", target_kind: "tatra", tatra_field: "territory", extension_key: null, score_combined: 1 },
];

const COMPANY_B_MAPPINGS: MappingRow[] = [
  { source_column: "company_name", target_kind: "tatra", tatra_field: "account_name", extension_key: null, score_combined: 1 },
  { source_column: "rep_assigned", target_kind: "tatra", tatra_field: "owner", extension_key: null, score_combined: 1 },
  { source_column: "acct_tier", target_kind: "tatra", tatra_field: "rank", extension_key: null, score_combined: 1 },
  { source_column: "last_touch_date", target_kind: "tatra", tatra_field: "last_activity", extension_key: null, score_combined: 1 },
  { source_column: "region_state", target_kind: "tatra", tatra_field: "state", extension_key: null, score_combined: 1 },
  { source_column: "market_segment", target_kind: "tatra", tatra_field: "segment", extension_key: null, score_combined: 1 },
  { source_column: "vertical", target_kind: "tatra", tatra_field: "category", extension_key: null, score_combined: 1 },
  { source_column: "sales_territory", target_kind: "tatra", tatra_field: "territory", extension_key: null, score_combined: 1 },
  { source_column: "crm_id", target_kind: "extension", tatra_field: null, extension_key: "crm_id", score_combined: 1 },
  { source_column: "annual_revenue_est", target_kind: "extension", tatra_field: null, extension_key: "annual_revenue_est", score_combined: 1 },
  { source_column: "lead_source_channel", target_kind: "extension", tatra_field: null, extension_key: "lead_source_channel", score_combined: 1 },
];

const TATRA_FIELDS_META = [
  "account_name",
  "owner",
  "rank",
  "engagement_temperature",
  "last_activity",
  "state",
  "segment",
  "category",
  "territory",
] as const;

/**
 * Replaces per-job mapping audit rows (`doc/design.md` §10.3–10.4) with stub dictionary mappings.
 */
export async function replaceStubIngestMetadata(
  client: PoolClient,
  jobId: string,
  profile: Exclude<CsvProfile, "unknown">,
): Promise<void> {
  await client.query(`DELETE FROM ingest_field_mappings WHERE job_id = $1`, [jobId]);
  await client.query(`DELETE FROM ingest_field_metadata WHERE job_id = $1`, [jobId]);

  const mappings = profile === "company_a" ? COMPANY_A_MAPPINGS : COMPANY_B_MAPPINGS;

  for (const m of mappings) {
    await client.query(
      `
      INSERT INTO ingest_field_mappings (
        job_id, source_column, target_kind, tatra_field, extension_key,
        score_combined, requires_review
      )
      VALUES ($1, $2, $3, $4, $5, $6, false)
      `,
      [
        jobId,
        m.source_column,
        m.target_kind,
        m.tatra_field,
        m.extension_key,
        m.score_combined,
      ],
    );
  }

  const metaBase = { profile, mapping_source: "stub_dictionary" as const };
  for (const field of TATRA_FIELDS_META) {
    await client.query(
      `
      INSERT INTO ingest_field_metadata (job_id, tatra_field, metadata, observed_values_sample)
      VALUES ($1, $2, $3::jsonb, '[]'::jsonb)
      `,
      [jobId, field, JSON.stringify({ ...metaBase, field })],
    );
  }

  await client.query(
    `
    UPDATE ingest_jobs
    SET field_status = $2::jsonb,
        updated_at = now()
    WHERE id = $1
    `,
    [
      jobId,
      JSON.stringify({
        profile,
        tatra_fields_documented: TATRA_FIELDS_META.length,
        mapping_rows: mappings.length,
      }),
    ],
  );
}

/** Audit rows for custom header → Tatra mapping (HITL `columns` shape). */
export async function replaceIngestMetadataFromColumnMap(
  client: PoolClient,
  jobId: string,
  tatra: Partial<Record<TatraColumnField, string>>,
  extensions: Record<string, string> | undefined,
): Promise<void> {
  await client.query(`DELETE FROM ingest_field_mappings WHERE job_id = $1`, [jobId]);
  await client.query(`DELETE FROM ingest_field_metadata WHERE job_id = $1`, [jobId]);

  for (const [field, sourceColumn] of Object.entries(tatra)) {
    if (!sourceColumn) continue;
    await client.query(
      `
      INSERT INTO ingest_field_mappings (
        job_id, source_column, target_kind, tatra_field, extension_key,
        score_combined, requires_review
      )
      VALUES ($1, $2, 'tatra', $3, NULL, 1, false)
      `,
      [jobId, sourceColumn, field],
    );
  }

  if (extensions) {
    for (const [extKey, sourceColumn] of Object.entries(extensions)) {
      await client.query(
        `
        INSERT INTO ingest_field_mappings (
          job_id, source_column, target_kind, tatra_field, extension_key,
          score_combined, requires_review
        )
        VALUES ($1, $2, 'extension', NULL, $3, 1, false)
        `,
        [jobId, sourceColumn, extKey],
      );
    }
  }

  const metaBase = { profile: "custom", mapping_source: "hitl_column_map" as const };
  for (const field of TATRA_FIELDS_META) {
    await client.query(
      `
      INSERT INTO ingest_field_metadata (job_id, tatra_field, metadata, observed_values_sample)
      VALUES ($1, $2, $3::jsonb, '[]'::jsonb)
      `,
      [jobId, field, JSON.stringify({ ...metaBase, field })],
    );
  }

  const mappingRows =
    Object.keys(tatra).filter((k) => tatra[k as TatraColumnField]).length +
    (extensions ? Object.keys(extensions).length : 0);

  await client.query(
    `
    UPDATE ingest_jobs
    SET field_status = $2::jsonb,
        updated_at = now()
    WHERE id = $1
    `,
    [
      jobId,
      JSON.stringify({
        profile: "custom",
        tatra_fields_documented: TATRA_FIELDS_META.length,
        mapping_rows: mappingRows,
      }),
    ],
  );
}

/** Persist analyzer-generated mapping rows + field metadata (`doc/design.md` §10.3–10.4). */
export async function replaceIngestMetadataFromAnalysis(
  client: PoolClient,
  jobId: string,
  analysis: IngestAnalyzerResult,
): Promise<void> {
  await client.query(`DELETE FROM ingest_field_mappings WHERE job_id = $1`, [jobId]);
  await client.query(`DELETE FROM ingest_field_metadata WHERE job_id = $1`, [jobId]);

  for (const row of analysis.mappingRows) {
    await client.query(
      `
      INSERT INTO ingest_field_mappings (
        job_id, source_column, target_kind, tatra_field, extension_key,
        score_llm, score_fuzzy, score_combined, score_details, llm_rationale, requires_review
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11)
      `,
      [
        jobId,
        row.source_column,
        row.target_kind,
        row.tatra_field,
        row.extension_key,
        row.score_llm,
        row.score_fuzzy,
        row.score_combined,
        JSON.stringify(row.score_details ?? {}),
        row.llm_rationale,
        row.requires_review,
      ],
    );
  }

  for (const field of analysis.fieldMetadata) {
    await client.query(
      `
      INSERT INTO ingest_field_metadata (job_id, tatra_field, metadata, observed_values_sample)
      VALUES ($1, $2, $3::jsonb, $4::jsonb)
      `,
      [
        jobId,
        field.tatra_field,
        JSON.stringify(field.metadata ?? {}),
        JSON.stringify(field.observed_values_sample ?? []),
      ],
    );
  }

  await client.query(
    `
    UPDATE ingest_jobs
    SET field_status = $2::jsonb,
        updated_at = now()
    WHERE id = $1
    `,
    [
      jobId,
      JSON.stringify({
        profile: "analyzer",
        mapping_rows: analysis.mappingRows.length,
        review_required: analysis.reviewRequired,
        review_reasons: analysis.reviewReasons,
        missing_required: analysis.missingRequired,
        conflicts: analysis.conflicts,
      }),
    ],
  );
}
