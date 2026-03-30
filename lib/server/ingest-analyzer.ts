import {
  getIngestMappingConfidenceThreshold,
  isIngestStrictReviewEnabled,
} from "@/lib/env";
import {
  TATRA_COLUMN_FIELDS,
  parseUsDate,
  type TatraColumnField,
} from "@/lib/server/ingest-csv";

type CandidateScores = {
  score_llm: number | null;
  score_fuzzy: number;
  score_value_shape: number;
  score_context_consistency: number;
  score_combined: number;
};

export type AnalyzerMappingDecision = {
  source_column: string;
  target_kind: "tatra" | "extension" | "ignored";
  tatra_field: TatraColumnField | null;
  extension_key: string | null;
  score_llm: number | null;
  score_fuzzy: number;
  score_combined: number;
  score_details: Record<string, unknown>;
  llm_rationale: string | null;
  requires_review: boolean;
  review_reasons: string[];
};

type FieldSampleMeta = {
  nonEmpty: number;
  values: string[];
  distinctCount: number;
  dateLikeRatio: number;
  stateLikeRatio: number;
  rankLikeRatio: number;
  tempLikeRatio: number;
};

export type IngestAnalyzerResult = {
  tatra: Partial<Record<TatraColumnField, string>>;
  extensions: Record<string, string>;
  mappingRows: AnalyzerMappingDecision[];
  missingRequired: string[];
  conflicts: Array<{
    tatra_field: TatraColumnField;
    source_columns: string[];
    confidence_gap: number;
  }>;
  reviewRequired: boolean;
  reviewReasons: string[];
  fieldMetadata: Array<{
    tatra_field: TatraColumnField;
    metadata: Record<string, unknown>;
    observed_values_sample: unknown[];
  }>;
};

const FIELD_SYNONYMS: Record<TatraColumnField, string[]> = {
  account_name: ["account name", "company", "company name", "account", "cliente", "nombre"],
  owner: ["owner", "account owner", "rep", "sales rep", "rep assigned", "assigned"],
  rank: ["rank", "tier", "account rank", "acct tier", "priority"],
  engagement_temperature: ["rating", "temperature", "hot", "warm", "cold", "engagement"],
  last_activity: ["last activity", "last touch", "activity date", "fecha", "ultima"],
  state: ["state", "region state", "province"],
  segment: ["segment", "market segment"],
  category: ["category", "vertical", "industry"],
  territory: ["territory", "region", "sales territory"],
};

const US_STATES = new Set([
  "AL","AK","AZ","AR","CA","CO","CT","DE","FL","GA","HI","ID","IL","IN","IA","KS","KY","LA",
  "ME","MD","MA","MI","MN","MS","MO","MT","NE","NV","NH","NJ","NM","NY","NC","ND","OH","OK",
  "OR","PA","RI","SC","SD","TN","TX","UT","VT","VA","WA","WV","WI","WY","DC",
]);

function normalizeHeader(value: string): string {
  return value
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function slug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 64);
}

function tokenSet(value: string): Set<string> {
  return new Set(normalizeHeader(value).split(" ").filter(Boolean));
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const t of a) if (b.has(t)) intersection += 1;
  const union = a.size + b.size - intersection;
  return union > 0 ? intersection / union : 0;
}

function scoreHeader(header: string, field: TatraColumnField): number {
  const h = normalizeHeader(header);
  if (h === field.replace(/_/g, " ")) return 1;
  const hs = tokenSet(h);
  let best = 0;
  for (const s of FIELD_SYNONYMS[field]) {
    const sim = jaccard(hs, tokenSet(s));
    if (sim > best) best = sim;
    if (normalizeHeader(s) === h) return 1;
  }
  return Number(best.toFixed(3));
}

function buildSampleMeta(records: Record<string, string>[], header: string): FieldSampleMeta {
  const values: string[] = [];
  for (let i = 0; i < records.length; i++) {
    const v = records[i]?.[header];
    if (typeof v === "string" && v.trim()) values.push(v.trim());
    if (values.length >= 80) break;
  }

  const distinct = new Set(values.map((v) => v.toLowerCase()));
  let dateLike = 0;
  let stateLike = 0;
  let rankLike = 0;
  let tempLike = 0;
  for (const v of values) {
    const up = v.toUpperCase();
    if (parseUsDate(v) || /^\d{4}-\d{2}-\d{2}$/.test(v)) dateLike += 1;
    if (US_STATES.has(up) || /^[A-Z]{2}$/.test(up)) stateLike += 1;
    if (/^(A|B|C|D|NP)$/i.test(v) || /(tier|rank)/i.test(header)) rankLike += 1;
    if (/(hot|warm|cold)/i.test(v) || /^\d+\s*-\s*(hot|warm|cold)$/i.test(v)) tempLike += 1;
  }

  const denom = values.length || 1;
  return {
    nonEmpty: values.length,
    values: values.slice(0, 5),
    distinctCount: distinct.size,
    dateLikeRatio: dateLike / denom,
    stateLikeRatio: stateLike / denom,
    rankLikeRatio: rankLike / denom,
    tempLikeRatio: tempLike / denom,
  };
}

function scoreValueShape(
  field: TatraColumnField,
  meta: FieldSampleMeta,
): number {
  switch (field) {
    case "last_activity":
      return Number(Math.min(1, meta.dateLikeRatio * 1.2).toFixed(3));
    case "state":
      return Number(Math.min(1, meta.stateLikeRatio * 1.1).toFixed(3));
    case "rank":
      return Number(Math.min(1, meta.rankLikeRatio * 1.2).toFixed(3));
    case "engagement_temperature":
      return Number(Math.min(1, meta.tempLikeRatio * 1.2).toFixed(3));
    case "account_name":
      return meta.distinctCount > 10 ? 0.8 : 0.45;
    case "owner":
      return meta.distinctCount > 2 ? 0.6 : 0.35;
    default:
      return meta.nonEmpty > 0 ? 0.5 : 0.2;
  }
}

function combineScores(scores: CandidateScores): number {
  const combined =
    scores.score_fuzzy * 0.45 +
    scores.score_value_shape * 0.35 +
    scores.score_context_consistency * 0.2;
  return Number(Math.max(0, Math.min(1, combined)).toFixed(3));
}

export function analyzeIngestSchema(
  records: Record<string, string>[],
  headers: string[],
): IngestAnalyzerResult {
  const threshold = getIngestMappingConfidenceThreshold();
  const chosenForField = new Map<TatraColumnField, AnalyzerMappingDecision>();
  const mappingRows: AnalyzerMappingDecision[] = [];
  const conflicts: IngestAnalyzerResult["conflicts"] = [];
  const reviewReasons = new Set<string>();

  for (const header of headers) {
    const sampleMeta = buildSampleMeta(records, header);
    let bestField: TatraColumnField | null = null;
    let bestCombined = -1;
    let secondCombined = -1;
    let bestScores: CandidateScores | null = null;

    for (const field of TATRA_COLUMN_FIELDS) {
      const score_fuzzy = scoreHeader(header, field);
      const score_value_shape = scoreValueShape(field, sampleMeta);
      const score_context_consistency = 1;
      const score_llm = null;
      const candidate: CandidateScores = {
        score_llm,
        score_fuzzy,
        score_value_shape,
        score_context_consistency,
        score_combined: 0,
      };
      candidate.score_combined = combineScores(candidate);

      if (candidate.score_combined > bestCombined) {
        secondCombined = bestCombined;
        bestCombined = candidate.score_combined;
        bestField = field;
        bestScores = candidate;
      } else if (candidate.score_combined > secondCombined) {
        secondCombined = candidate.score_combined;
      }
    }

    if (!bestField || !bestScores || bestCombined < 0.45) {
      mappingRows.push({
        source_column: header,
        target_kind: "extension",
        tatra_field: null,
        extension_key: slug(header) || "extra_field",
        score_llm: null,
        score_fuzzy: Number(bestCombined > 0 ? bestCombined.toFixed(3) : "0"),
        score_combined: Number(bestCombined > 0 ? bestCombined.toFixed(3) : "0"),
        score_details: {
          score_value_shape: bestScores?.score_value_shape ?? 0,
          score_context_consistency: bestScores?.score_context_consistency ?? 0,
          second_best_score: Number(secondCombined.toFixed(3)),
          sample_values: sampleMeta.values,
        },
        llm_rationale: null,
        requires_review: false,
        review_reasons: [],
      });
      continue;
    }

    const confidenceGap = Number((bestCombined - Math.max(secondCombined, 0)).toFixed(3));
    const requiresLowConfidence = bestCombined < threshold;
    const requiresAmbiguous = confidenceGap < 0.08;

    const row: AnalyzerMappingDecision = {
      source_column: header,
      target_kind: "tatra",
      tatra_field: bestField,
      extension_key: null,
      score_llm: null,
      score_fuzzy: bestScores.score_fuzzy,
      score_combined: bestCombined,
      score_details: {
        score_value_shape: bestScores.score_value_shape,
        score_context_consistency: bestScores.score_context_consistency,
        confidence_gap: confidenceGap,
        second_best_score: Number(secondCombined.toFixed(3)),
        sample_values: sampleMeta.values,
      },
      llm_rationale: null,
      requires_review: requiresLowConfidence || requiresAmbiguous,
      review_reasons: [
        ...(requiresLowConfidence ? ["LOW_CONFIDENCE_MAPPING"] : []),
        ...(requiresAmbiguous ? ["AMBIGUOUS_TARGET_COLLISION"] : []),
      ],
    };
    mappingRows.push(row);

    const previous = chosenForField.get(bestField);
    if (!previous || row.score_combined > previous.score_combined) {
      if (previous) {
        conflicts.push({
          tatra_field: bestField,
          source_columns: [previous.source_column, row.source_column],
          confidence_gap: Number((row.score_combined - previous.score_combined).toFixed(3)),
        });
      }
      chosenForField.set(bestField, row);
    }

    if (row.review_reasons.length) {
      for (const reason of row.review_reasons) reviewReasons.add(reason);
    }
  }

  // Only highest-confidence column per tatra field is auto-selected.
  const tatra: Partial<Record<TatraColumnField, string>> = {};
  const selectedColumns = new Set<string>();
  for (const [field, row] of chosenForField.entries()) {
    tatra[field] = row.source_column;
    selectedColumns.add(row.source_column);
  }

  const extensions: Record<string, string> = {};
  for (const row of mappingRows) {
    if (selectedColumns.has(row.source_column)) continue;
    const key = row.extension_key ?? (slug(row.source_column) || "extra_field");
    extensions[key] = row.source_column;
  }

  if (!tatra.account_name) {
    reviewReasons.add("MISSING_REQUIRED_FIELD");
  }
  if (conflicts.length > 0) {
    reviewReasons.add("AMBIGUOUS_TARGET_COLLISION");
  }

  const fieldMetadata = TATRA_COLUMN_FIELDS.map((field) => {
    const source = tatra[field] ?? null;
    const sample = source ? buildSampleMeta(records, source).values : [];
    return {
      tatra_field: field,
      metadata: {
        mapping_source: "analyzer_v1",
        confidence_threshold: threshold,
        source_column: source,
      },
      observed_values_sample: sample,
    };
  });

  if (isIngestStrictReviewEnabled()) {
    reviewReasons.add("LOW_CONFIDENCE_MAPPING");
  }

  return {
    tatra,
    extensions,
    mappingRows,
    missingRequired: tatra.account_name ? [] : ["account_name"],
    conflicts,
    reviewRequired: reviewReasons.size > 0,
    reviewReasons: [...reviewReasons],
    fieldMetadata,
  };
}

