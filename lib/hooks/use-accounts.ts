"use client";

import { useCallback, useEffect, useState } from "react";

import { useDemoSettings } from "@/components/demo/demo-settings-provider";
import { fetchAccountsList } from "@/lib/api/accounts";
import { scopeToQueryParam } from "@/lib/demo/company-scope";
import type { AccountRow, AccountsListResponse } from "@/lib/types/api";

export type UseAccountsParams = {
  limit?: number;
  offset?: number;
  state?: string;
  rank?: string;
  /** Legacy demo filter — prefer `company_ids` from shell scope. */
  company?: "a" | "b" | "all";
};

/**
 * `GET /api/accounts` with shell **`company_ids`** scope (`plan/frontend_plan.md` §4.1).
 */
export function useAccounts(params: UseAccountsParams = {}) {
  const { getSessionCompanyScopeForApi } = useDemoSettings();
  const limit = params.limit ?? 50;
  const offset = params.offset ?? 0;
  const state = params.state;
  const rank = params.rank;
  const company = params.company;

  const [data, setData] = useState<AccountRow[]>([]);
  const [meta, setMeta] = useState<AccountsListResponse["meta"] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const scope = getSessionCompanyScopeForApi();
      const company_ids =
        scope.length > 0 ? scopeToQueryParam(scope) : undefined;
      const res = await fetchAccountsList({
        company_ids,
        limit,
        offset,
        state: state || undefined,
        rank: rank || undefined,
        company,
      });
      setData(res.data);
      setMeta(res.meta);
    } catch (e) {
      setError(e);
      setData([]);
      setMeta(null);
    } finally {
      setLoading(false);
    }
  }, [
    getSessionCompanyScopeForApi,
    limit,
    offset,
    state,
    rank,
    company,
  ]);

  useEffect(() => {
    void load();
  }, [load]);

  return {
    data,
    meta,
    loading,
    error,
    refetch: load,
  };
}
