import test from "node:test";
import assert from "node:assert/strict";

import {
  fingerprintCanonicalTatraIngest,
  fingerprintFromPersistedAccounts,
} from "../lib/server/ingest-canonical-fingerprint";
import {
  mapCompanyARow,
  mapPresetProfileToRows,
  parseCsvContent,
} from "../lib/server/ingest-csv";

test("canonical Tatra fingerprint is invariant to row order", () => {
  const companyId = "10000000-0000-4000-8000-000000000001";
  const r0 = { "Account Name": "Acme", "Account Rank": "1", Rating: "Hot", "Account Owner": "Bob", "Last Activity": "1/1/2025", State: "CA", Segment: "s", Category: "c", Region: "r" };
  const r1 = { "Account Name": "Beta", "Account Rank": "2", Rating: "Cold", "Account Owner": "Ann", "Last Activity": "2/1/2025", State: "NY", Segment: "s2", Category: "c2", Region: "r2" };
  const a = mapPresetProfileToRows("company_a", [r0, r1]);
  const b = mapPresetProfileToRows("company_a", [r1, r0]);
  assert.equal(
    fingerprintCanonicalTatraIngest(companyId, a),
    fingerprintCanonicalTatraIngest(companyId, b),
  );
});

test("canonical fingerprint differs by company id", () => {
  const rows = [
    mapCompanyARow(
      {
        "Account Name": "Solo",
        "Account Rank": "1",
        Rating: "Warm",
        "Account Owner": "x",
        "Last Activity": "",
        State: "",
        Segment: "",
        Category: "",
        Region: "",
      },
      0,
    )!,
  ];
  assert.notEqual(
    fingerprintCanonicalTatraIngest("10000000-0000-4000-8000-000000000001", rows),
    fingerprintCanonicalTatraIngest("10000000-0000-4000-8000-000000000002", rows),
  );
});

test("persisted account rows produce same fingerprint as preset mapping", () => {
  const companyId = "10000000-0000-4000-8000-000000000001";
  const records = parseCsvContent(
    "Account Name,Account Rank,Rating,Account Owner,Last Activity,State,Segment,Category,Region\nAcme,1,Hot,Bob,1/1/2025,CA,s,c,r\n",
  );
  const fromMap = fingerprintCanonicalTatraIngest(
    companyId,
    mapPresetProfileToRows("company_a", records),
  );
  const persisted = fingerprintFromPersistedAccounts(companyId, [
    {
      account_name: "Acme",
      display_account_name: "Acme",
      match_key: "acme",
      owner: "Bob",
      rank: "1",
      engagement_temperature: "Hot",
      last_activity: "2025-01-01",
      state: "CA",
      segment: "s",
      category: "c",
      territory: "r",
      extensions: {},
    },
  ]);
  assert.equal(fromMap, persisted);
});

test("different CSV text can yield same canonical fingerprint (Company A)", () => {
  const companyId = "10000000-0000-4000-8000-000000000001";
  const csvA = "Account Name,Account Rank,Rating,Account Owner,Last Activity,State,Segment,Category,Region\nAcme,1,Hot,Bob,1/1/2025,CA,s,c,r\n";
  const csvB = "Account Name,Account Rank,Rating,Account Owner,Last Activity,State,Segment,Category,Region\nAcme,1,Hot,Bob,01/01/2025,CA,s,c,r\n";
  const pa = parseCsvContent(csvA);
  const pb = parseCsvContent(csvB);
  const fa = fingerprintCanonicalTatraIngest(
    companyId,
    mapPresetProfileToRows("company_a", pa),
  );
  const fb = fingerprintCanonicalTatraIngest(
    companyId,
    mapPresetProfileToRows("company_a", pb),
  );
  assert.equal(fa, fb);
});
