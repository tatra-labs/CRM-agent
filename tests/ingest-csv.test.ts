import test from "node:test";
import assert from "node:assert/strict";

import {
  computeMatchKey,
  detectProfile,
  mapRowsFromColumnMap,
  normalizeState,
  parseApprovedIngestMapping,
  parseCsvContentWithMode,
  parseUsDate,
} from "../lib/server/ingest-csv";

test("computeMatchKey normalizes punctuation and case", () => {
  assert.equal(computeMatchKey("Acme, LLC."), "acme llc");
  assert.equal(computeMatchKey("  Foo   Bar  "), "foo bar");
});

test("parseUsDate accepts MM/DD/YYYY", () => {
  assert.equal(parseUsDate("7/21/2025"), "2025-07-21");
  assert.equal(parseUsDate("07/01/2025"), "2025-07-01");
  assert.equal(parseUsDate(""), null);
  assert.equal(parseUsDate("not-a-date"), null);
});

test("normalizeState handles two-letter and N/A", () => {
  assert.equal(normalizeState("ca"), "CA");
  assert.equal(normalizeState("N/A"), null);
  assert.equal(normalizeState("  "), null);
});

test("detectProfile recognizes company A and B shapes", () => {
  assert.equal(
    detectProfile(["Account Name", "Account Rank", "x"]),
    "company_a",
  );
  assert.equal(detectProfile(["company_name", "acct_tier"]), "company_b");
  assert.equal(detectProfile(["foo", "bar"]), "unknown");
});

test("parseApprovedIngestMapping accepts preset and columns", () => {
  assert.deepEqual(parseApprovedIngestMapping({ preset: "company_a" }), {
    type: "preset",
    preset: "company_a",
  });
  const cols = parseApprovedIngestMapping({
    columns: { account_name: "Co", owner: "Rep" },
  });
  assert.equal(cols?.type, "columns");
  if (cols?.type === "columns") {
    assert.equal(cols.tatra.account_name, "Co");
    assert.equal(cols.tatra.owner, "Rep");
  }
  assert.equal(parseApprovedIngestMapping({}), null);
});

test("mapRowsFromColumnMap preserves extensions", () => {
  const records = [
    {
      Name: "A",
      ext_x: "1",
      ext_y: "2",
    },
  ];
  const rows = mapRowsFromColumnMap(
    records,
    { account_name: "Name" },
    { foo: "ext_x", bar: "ext_y" },
  );
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0]!.extensions, { foo: "1", bar: "2" });
});

test("parseCsvContentWithMode stream matches sync for small input", () => {
  const csv = "a,b\n1,2\n";
  const sync = parseCsvContentWithMode(csv, "sync");
  const stream = parseCsvContentWithMode(csv, "stream");
  assert.deepEqual(sync, stream);
});
