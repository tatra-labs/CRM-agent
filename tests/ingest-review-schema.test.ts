import test from "node:test";
import assert from "node:assert/strict";

import { ingestReviewBodySchema } from "../lib/types/api";

test("ingestReviewBodySchema accepts preset mapping", () => {
  const r = ingestReviewBodySchema.safeParse({
    mapping: { preset: "company_a" },
  });
  assert.equal(r.success, true);
});

test("ingestReviewBodySchema accepts columns mapping with conflict resolution", () => {
  const r = ingestReviewBodySchema.safeParse({
    mapping: {
      columns: {
        account_name: "Company",
        owner: "Owner",
      },
      extensions: { crm: "id" },
    },
    conflict_resolution: {
      rank: {
        strategy: "letter_primary_temperature_secondary",
        rank_column: "Rank",
        engagement_temperature_column: "Temp",
      },
    },
  });
  assert.equal(r.success, true);
});

test("ingestReviewBodySchema rejects empty account_name column", () => {
  const r = ingestReviewBodySchema.safeParse({
    mapping: {
      columns: {
        account_name: "",
      },
    },
  });
  assert.equal(r.success, false);
});

test("ingestReviewBodySchema rejects invalid preset", () => {
  const r = ingestReviewBodySchema.safeParse({
    mapping: { preset: "company_c" },
  });
  assert.equal(r.success, false);
});
