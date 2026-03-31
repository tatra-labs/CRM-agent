/**
 * Heuristic ranking of TCRC rows for deictic referral (“that result”, prior answer).
 */
export type ReferralCandidate = {
  id: string;
  summaryIntent: string;
  createdAt: string;
  resultType: string;
};

const UUID_RE =
  /[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/gi;

function tokenize(s: string): Set<string> {
  return new Set(
    s
      .toLowerCase()
      .split(/\W+/)
      .filter((t) => t.length > 2),
  );
}

/**
 * Score TCRC candidates against the user query: UUID mention wins; else token overlap + light recency.
 */
export function rankCandidatesForReferral(
  userQuery: string,
  candidates: ReferralCandidate[],
): { id: string; score: number }[] {
  const q = userQuery.toLowerCase();
  const mentioned = new Set<string>();
  for (const m of q.matchAll(UUID_RE)) {
    mentioned.add(m[0].toLowerCase());
  }
  const queryTokens = tokenize(q);

  const scored = candidates.map((c) => {
    let score = 0;
    if (mentioned.has(c.id.toLowerCase())) {
      score += 100;
    }
    const intentTokens = tokenize(c.summaryIntent);
    for (const t of queryTokens) {
      if (intentTokens.has(t)) score += 3;
    }
    const t = Date.parse(c.createdAt);
    if (!Number.isNaN(t)) {
      score += t / 1e15;
    }
    return { id: c.id, score };
  });

  return scored.sort((a, b) => b.score - a.score);
}

export function intentFromSummaryPayload(summary: unknown): string {
  if (!summary || typeof summary !== "object") return "";
  const o = summary as Record<string, unknown>;
  const intent = o.intent;
  return typeof intent === "string" ? intent : "";
}
