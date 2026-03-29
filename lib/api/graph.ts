import { z } from "zod";

import { apiFetch } from "@/lib/api/client";
import { apiRoutes } from "@/lib/api/routes";
import { graphStatsResponseSchema } from "@/lib/types/api";

import type { GraphQueryRequest } from "@/lib/types/api";

const graphQueryResponseSchema = z.unknown();

export async function fetchGraphStats() {
  return apiFetch(apiRoutes.graphStats, {
    method: "GET",
    schema: graphStatsResponseSchema,
  });
}

export async function postGraphQuery(
  body: GraphQueryRequest,
): Promise<unknown> {
  const res = await apiFetch(apiRoutes.graphQuery, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    schema: graphQueryResponseSchema,
  });
  if (!res) throw new Error("Empty graph query response");
  return res;
}
