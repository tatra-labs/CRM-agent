import test from "node:test";
import assert from "node:assert/strict";

import { analyzeIngestSchema } from "../lib/server/ingest-analyzer";

test("analyzer auto-accepts clear schema with high-confidence matches", () => {
  const headers = [
    "company_name",
    "rep_assigned",
    "acct_tier",
    "last_touch_date",
    "region_state",
    "market_segment",
    "vertical",
    "sales_territory",
    "crm_id",
  ];
  const records = [
    {
      company_name: "Pinnacle Supply & Associates",
      rep_assigned: "Rachel Grant",
      acct_tier: "A",
      last_touch_date: "07/21/2025",
      region_state: "CA",
      market_segment: "Enterprise",
      vertical: "Manufacturing",
      sales_territory: "West",
      crm_id: "CRM-001",
    },
    {
      company_name: "North Ridge Labs",
      rep_assigned: "Nicole Clark",
      acct_tier: "B",
      last_touch_date: "07/18/2025",
      region_state: "WA",
      market_segment: "Mid-Market",
      vertical: "Biotech",
      sales_territory: "Northwest",
      crm_id: "CRM-002",
    },
  ];

  const result = analyzeIngestSchema(records, headers);

  assert.equal(result.reviewRequired, false);
  assert.equal(result.missingRequired.length, 0);
  assert.equal(result.tatra.account_name, "company_name");
  assert.equal(result.tatra.owner, "rep_assigned");
  assert.equal(result.tatra.rank, "acct_tier");
  assert.equal(result.tatra.last_activity, "last_touch_date");
  assert.equal(result.tatra.state, "region_state");
  assert.equal(result.extensions.crm_id, "crm_id");
  assert.ok(result.mappingRows.length >= headers.length);
});

test("analyzer requires review when required account field cannot be mapped", () => {
  const headers = ["mystery_col_1", "mystery_col_2", "mystery_col_3"];
  const records = [
    {
      mystery_col_1: "alpha",
      mystery_col_2: "beta",
      mystery_col_3: "gamma",
    },
    {
      mystery_col_1: "delta",
      mystery_col_2: "epsilon",
      mystery_col_3: "zeta",
    },
  ];

  const result = analyzeIngestSchema(records, headers);

  assert.equal(result.reviewRequired, true);
  assert.ok(result.reviewReasons.includes("MISSING_REQUIRED_FIELD"));
  assert.equal(result.tatra.account_name, undefined);
});

test("strict review forces human review even for high-confidence mappings", () => {
  process.env.INGEST_STRICT_REVIEW = "true";
  try {
    const headers = [
      "company_name",
      "rep_assigned",
      "acct_tier",
      "last_touch_date",
      "region_state",
      "market_segment",
      "vertical",
      "sales_territory",
      "crm_id",
    ];
    const records = [
      {
        company_name: "Pinnacle Supply & Associates",
        rep_assigned: "Rachel Grant",
        acct_tier: "A",
        last_touch_date: "07/21/2025",
        region_state: "CA",
        market_segment: "Enterprise",
        vertical: "Manufacturing",
        sales_territory: "West",
        crm_id: "CRM-001",
      },
    ];
    const result = analyzeIngestSchema(records, headers);
    assert.equal(result.reviewRequired, true);
    assert.ok(result.reviewReasons.includes("LOW_CONFIDENCE_MAPPING"));
  } finally {
    delete process.env.INGEST_STRICT_REVIEW;
  }
});

