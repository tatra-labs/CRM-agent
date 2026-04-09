import test from "node:test";
import assert from "node:assert/strict";

import {
  rankCandidatesForReferral,
  intentFromSummaryPayload,
} from "@/lib/server/agent-part3/referral-cache";

test("rankCandidatesForReferral prefers explicit UUID in query", () => {
  const id = "aaaaaaaa-bbbb-4ccc-dddd-eeeeeeeeeeee";
  const ranked = rankCandidatesForReferral(`show me ${id} again`, [
    {
      id,
      summaryIntent: "revenue by quarter",
      createdAt: "2026-03-30T10:00:00.000Z",
      resultType: "sql_result",
    },
    {
      id: "bbbbbbbb-bbbb-4ccc-dddd-eeeeeeeeeeee",
      summaryIntent: "revenue by quarter",
      createdAt: "2026-03-30T09:00:00.000Z",
      resultType: "sql_result",
    },
  ]);
  assert.equal(ranked[0]?.id, id);
});

test("rankCandidatesForReferral uses token overlap when no UUID", () => {
  const ranked = rankCandidatesForReferral("that revenue quarter breakdown", [
    {
      id: "aaaaaaaa-bbbb-4ccc-dddd-eeeeeeeeeeee",
      summaryIntent: "revenue breakdown by quarter for West Coast",
      createdAt: "2026-03-30T10:00:00.000Z",
      resultType: "sql_result",
    },
    {
      id: "bbbbbbbb-bbbb-4ccc-dddd-eeeeeeeeeeee",
      summaryIntent: "unrelated headcount",
      createdAt: "2026-03-30T11:00:00.000Z",
      resultType: "sql_result",
    },
  ]);
  assert.equal(ranked[0]?.id, "aaaaaaaa-bbbb-4ccc-dddd-eeeeeeeeeeee");
});

test("intentFromSummaryPayload reads intent field", () => {
  assert.equal(
    intentFromSummaryPayload({ intent: "List open deals" }),
    "List open deals",
  );
  assert.equal(intentFromSummaryPayload(null), "");
});
