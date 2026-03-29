"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { useToast } from "@/components/demo/toast-provider";
import { apiFetch } from "@/lib/api/client";
import { apiRoutes } from "@/lib/api/routes";
import {
  companiesListResponseSchema,
  type CompanyRecord,
} from "@/lib/types/api";

type DemoCompaniesContextValue = {
  companies: CompanyRecord[];
  loading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
};

const DemoCompaniesContext = createContext<DemoCompaniesContextValue | null>(
  null,
);

export function DemoCompaniesProvider({ children }: { children: ReactNode }) {
  const { showToast } = useToast();
  const [companies, setCompanies] = useState<CompanyRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch(apiRoutes.companies, {
        schema: companiesListResponseSchema,
      });
      setCompanies(data?.data ?? []);
    } catch (e) {
      const msg =
        e instanceof Error ? e.message : "Failed to load companies";
      setError(msg);
      setCompanies([]);
      showToast(msg, "error");
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  const value = useMemo<DemoCompaniesContextValue>(
    () => ({
      companies,
      loading,
      error,
      refetch,
    }),
    [companies, loading, error, refetch],
  );

  return (
    <DemoCompaniesContext.Provider value={value}>
      {children}
    </DemoCompaniesContext.Provider>
  );
}

export function useDemoCompanies(): DemoCompaniesContextValue {
  const ctx = useContext(DemoCompaniesContext);
  if (!ctx) {
    throw new Error("useDemoCompanies must be used under DemoCompaniesProvider");
  }
  return ctx;
}
