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

import { SESSION_STORAGE_KEYS } from "@/lib/api/session-keys";
import {
  isCompanyId,
  normalizeScope,
  scopesEqual,
} from "@/lib/demo/company-scope";
import type { CompanyId } from "@/lib/types/api";

/** Agent 2 chat session lock — `session_company_scope` is immutable for this `sessionId`. */
export type ChatSessionLock = {
  sessionId: string;
  companies: CompanyId[];
};

export type DemoSettingsContextValue = {
  /** Company ids the user selected for agent access (when not session-locked). */
  accessibleCompanies: CompanyId[];
  setAccessibleCompanies: (next: CompanyId[]) => void;
  toggleCompany: (id: CompanyId) => void;
  lockedSession: ChatSessionLock | null;
  beginSessionLock: (sessionId: string, companies: CompanyId[]) => void;
  endSessionLock: () => void;
  isScopeLocked: boolean;
  /**
   * Value for `session_company_scope` on `POST /api/ask` and `POST /api/chat`
   * (`doc/backend-design.md` §2.5).
   */
  getSessionCompanyScopeForApi: () => CompanyId[];
  /**
   * Optional display string when the server exposes resolved tenant (e.g. `GET /api/me`).
   * Not wired until backend adds it.
   */
  resolvedTenantLabel: string | null;
  setResolvedTenantLabel: (label: string | null) => void;
};

export const DemoSettingsContext =
  createContext<DemoSettingsContextValue | null>(null);

function readAccessibleFromStorage(): CompanyId[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = sessionStorage.getItem(SESSION_STORAGE_KEYS.accessibleCompanies);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return normalizeScope(
          parsed.filter((x): x is CompanyId => isCompanyId(x)),
        );
      }
    }
  } catch {
    /* ignore */
  }
  return [];
}

function readLockFromStorage(): ChatSessionLock | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(SESSION_STORAGE_KEYS.chatSessionLock);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      sessionId?: string;
      companies?: unknown;
    };
    if (
      typeof parsed.sessionId === "string" &&
      Array.isArray(parsed.companies)
    ) {
      const companies = normalizeScope(
        parsed.companies.filter((x): x is CompanyId => isCompanyId(x)),
      );
      return { sessionId: parsed.sessionId, companies };
    }
  } catch {
    /* ignore */
  }
  return null;
}

export function DemoSettingsProvider({ children }: { children: ReactNode }) {
  const [accessibleCompanies, setAccessibleCompaniesState] = useState<
    CompanyId[]
  >([]);
  const [lockedSession, setLockedSession] = useState<ChatSessionLock | null>(
    null,
  );
  const [resolvedTenantLabel, setResolvedTenantLabel] = useState<
    string | null
  >(null);

  useEffect(() => {
    setAccessibleCompaniesState(readAccessibleFromStorage());
    setLockedSession(readLockFromStorage());
  }, []);

  const persistAccessible = useCallback((next: CompanyId[]) => {
    const norm = normalizeScope(next);
    sessionStorage.setItem(
      SESSION_STORAGE_KEYS.accessibleCompanies,
      JSON.stringify(norm),
    );
    setAccessibleCompaniesState(norm);
  }, []);

  const setAccessibleCompanies = useCallback(
    (next: CompanyId[]) => {
      if (lockedSession) return;
      persistAccessible(next);
    },
    [lockedSession, persistAccessible],
  );

  const toggleCompany = useCallback(
    (id: CompanyId) => {
      if (lockedSession) return;
      const has = accessibleCompanies.includes(id);
      const next = has
        ? accessibleCompanies.filter((s) => s !== id)
        : [...accessibleCompanies, id];
      persistAccessible(next);
    },
    [accessibleCompanies, lockedSession, persistAccessible],
  );

  const beginSessionLock = useCallback(
    (sessionId: string, companies: CompanyId[]) => {
      const lock: ChatSessionLock = {
        sessionId,
        companies: normalizeScope(companies),
      };
      sessionStorage.setItem(
        SESSION_STORAGE_KEYS.chatSessionLock,
        JSON.stringify(lock),
      );
      setLockedSession(lock);
    },
    [],
  );

  const endSessionLock = useCallback(() => {
    sessionStorage.removeItem(SESSION_STORAGE_KEYS.chatSessionLock);
    setLockedSession(null);
  }, []);

  const getSessionCompanyScopeForApi = useCallback((): CompanyId[] => {
    if (lockedSession) return lockedSession.companies;
    return accessibleCompanies;
  }, [lockedSession, accessibleCompanies]);

  const value = useMemo<DemoSettingsContextValue>(
    () => ({
      accessibleCompanies,
      setAccessibleCompanies,
      toggleCompany,
      lockedSession,
      beginSessionLock,
      endSessionLock,
      isScopeLocked: lockedSession !== null,
      getSessionCompanyScopeForApi,
      resolvedTenantLabel,
      setResolvedTenantLabel,
    }),
    [
      accessibleCompanies,
      setAccessibleCompanies,
      toggleCompany,
      lockedSession,
      beginSessionLock,
      endSessionLock,
      getSessionCompanyScopeForApi,
      resolvedTenantLabel,
    ],
  );

  return (
    <DemoSettingsContext.Provider value={value}>
      {children}
    </DemoSettingsContext.Provider>
  );
}

export function useDemoSettings(): DemoSettingsContextValue {
  const ctx = useContext(DemoSettingsContext);
  if (!ctx) {
    throw new Error("useDemoSettings must be used under DemoSettingsProvider");
  }
  return ctx;
}

export function useDemoSettingsOptional(): DemoSettingsContextValue | null {
  return useContext(DemoSettingsContext);
}

export function isScopeAllowedForSession(
  lock: ChatSessionLock | null,
  proposed: CompanyId[],
): boolean {
  if (!lock) return true;
  return scopesEqual(lock.companies, proposed);
}
