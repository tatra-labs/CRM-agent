/** Extract a single JSON object from model output (Part 3 — no agent-part2 imports). */
export function extractFirstJsonObjectPart3(text: string): unknown {
  const trimmed = text.trim();
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fence ? fence[1].trim() : trimmed;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) {
    throw new Error("No JSON object found in model output");
  }
  const slice = candidate.slice(start, end + 1);
  return JSON.parse(slice) as unknown;
}
