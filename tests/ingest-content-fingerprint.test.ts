import test from "node:test";
import assert from "node:assert/strict";

import { fingerprintIngestFileContent } from "../lib/server/ingest-content-fingerprint";

test("fingerprintIngestFileContent is stable SHA-256 hex", () => {
  assert.equal(
    fingerprintIngestFileContent(Buffer.from("a,b\nc,d\n")),
    "eafde52e304486ad92291694fa17012481621e71d08c45a643e23ed504d061cd",
  );
});
