import { getTavilyApiKey, isTavilyConfigured } from "@/lib/env";

export type TavilySnippet = { title: string; url: string; snippet: string };

/**
 * Thin Tavily REST client (platform utility; shared infra).
 * @see plan/agent_plan.md — internet search via Tavily API.
 */
export async function tavilySearch(input: {
  query: string;
  maxResults: number;
}): Promise<{ query: string; snippets: TavilySnippet[] }> {
  const apiKey = getTavilyApiKey();
  if (!apiKey) {
    return { query: input.query, snippets: [] };
  }

  const response = await fetch("https://api.tavily.com/search", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      api_key: apiKey,
      query: input.query,
      max_results: Math.min(Math.max(1, input.maxResults), 10),
      include_answer: false,
    }),
  });

  const payload = (await response.json()) as Record<string, unknown>;
  if (!response.ok) {
    return {
      query: input.query,
      snippets: [
        {
          title: "tavily_error",
          url: "",
          snippet: `Tavily request failed (${response.status}): ${JSON.stringify(payload)}`,
        },
      ],
    };
  }

  const results = Array.isArray(payload.results) ? payload.results : [];
  const snippets: TavilySnippet[] = results
    .filter((r): r is Record<string, unknown> => Boolean(r) && typeof r === "object")
    .map((r) => ({
      title: String(r.title ?? ""),
      url: String(r.url ?? ""),
      snippet: String(r.content ?? r.snippet ?? ""),
    }))
    .filter((s) => s.snippet.length > 0);

  return { query: input.query, snippets };
}

export function isTavilySearchAvailable(): boolean {
  return isTavilyConfigured();
}
