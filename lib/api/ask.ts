import { apiFetch } from "@/lib/api/client";
import { apiRoutes } from "@/lib/api/routes";
import { askResponseSchema } from "@/lib/types/api";

import type { AskRequest, AskResponse } from "@/lib/types/api";

export async function fetchAsk(body: AskRequest): Promise<AskResponse> {
  const res = await apiFetch(apiRoutes.ask, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    schema: askResponseSchema,
  });
  if (!res) throw new Error("Empty ask response");
  return res;
}
