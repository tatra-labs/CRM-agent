import assert from "node:assert/strict";
import test from "node:test";

import { buildTemporalContextFromUserText as buildP2 } from "@/lib/server/agent-part2/time/temporal-context";
import { buildTemporalContextFromUserText as buildP3 } from "@/lib/server/agent-part3/time/temporal-context";

function assertBuildersMatch(
  input: Parameters<typeof buildP2>[0],
): ReturnType<typeof buildP2> {
  const a = buildP2(input);
  const b = buildP3(input);
  assert.deepEqual(a, b);
  return a;
}

test("last week — prior ISO week Mon–Sun (UTC)", () => {
  const now = new Date("2026-03-23T15:00:00.000Z");
  const r = assertBuildersMatch({
    now,
    userText: "How many accounts closed last week?",
  });
  assert.ok(r);
  assert.equal(r!.start, "2026-03-16T00:00:00.000Z");
  assert.equal(r!.end, "2026-03-22T23:59:59.999Z");
  assert.match(r!.label, /last_week/);
});

test("past quarter — completed calendar quarter before current (UTC)", () => {
  const now = new Date("2026-03-30T12:00:00.000Z");
  const r = assertBuildersMatch({
    now,
    userText: "Revenue in the past quarter",
  });
  assert.ok(r);
  assert.equal(r!.start, "2025-10-01T00:00:00.000Z");
  assert.equal(r!.end, "2025-12-31T23:59:59.999Z");
});

test("Q3 with explicit year", () => {
  const now = new Date("2026-03-30T12:00:00.000Z");
  const r = assertBuildersMatch({
    now,
    userText: "Show Q3 2024 pipeline",
  });
  assert.ok(r);
  assert.equal(r!.start, "2024-07-01T00:00:00.000Z");
  assert.equal(r!.end, "2024-09-30T23:59:59.999Z");
});

test("since we last spoke — uses previous user message ts", () => {
  const now = new Date("2026-03-30T12:00:00.000Z");
  const prev = "2026-03-20T10:00:00.000Z";
  const r = assertBuildersMatch({
    now,
    userText: "What changed since we last spoke?",
    previousUserMessageTs: prev,
  });
  assert.ok(r);
  assert.equal(r!.start, prev);
  assert.equal(r!.end, now.toISOString());
});

test("since we last spoke without prior ts returns null", () => {
  const r = assertBuildersMatch({
    now: new Date("2026-03-30T12:00:00.000Z"),
    userText: "Since we last spoke, any updates?",
  });
  assert.equal(r, null);
});

test("no temporal phrase returns null", () => {
  const r = assertBuildersMatch({
    now: new Date("2026-03-30T12:00:00.000Z"),
    userText: "How many accounts total?",
  });
  assert.equal(r, null);
});

test("sessionTimezone appears in label only", () => {
  const r = assertBuildersMatch({
    now: new Date("2026-03-23T15:00:00.000Z"),
    userText: "last week",
    sessionTimezone: "America/Los_Angeles",
  });
  assert.ok(r);
  assert.match(r!.label, /America\/Los_Angeles/);
});
