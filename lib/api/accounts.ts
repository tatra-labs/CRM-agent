import { apiFetch } from "@/lib/api/client";
import { apiRoutes } from "@/lib/api/routes";
import { accountsListResponseSchema } from "@/lib/types/api";

import type { AccountsListResponse } from "@/lib/types/api";

export type FetchAccountsParams = {
  company_ids?: string;
  limit: number;
  offset: number;
  state?: string;
  rank?: string;
  /** Legacy demo filter (`doc/backend-design.md` §4.2). */
  company?: "a" | "b" | "all";
};

export async function fetchAccountsList(
  params: FetchAccountsParams,
): Promise<AccountsListResponse> {
  const sp = new URLSearchParams();
  if (params.company_ids) sp.set("company_ids", params.company_ids);
  sp.set("limit", String(params.limit));
  sp.set("offset", String(params.offset));
  if (params.state) sp.set("state", params.state);
  if (params.rank) sp.set("rank", params.rank);
  if (params.company) sp.set("company", params.company);
  const q = sp.toString();
  const path = q ? `${apiRoutes.accounts}?${q}` : apiRoutes.accounts;
  const res = await apiFetch(path, { schema: accountsListResponseSchema });
  if (!res) throw new Error("Empty accounts response");
  return res;
}
