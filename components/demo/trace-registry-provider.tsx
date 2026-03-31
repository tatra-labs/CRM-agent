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

import { fetchDebugTracesList } from "@/lib/api/debug-traces";
import { SESSION_STORAGE_KEYS } from "@/lib/api/session-keys";
import {
  traceEnvelopeSchema,
  type AskResponse,
  type ChatResponse,
  type TraceEnvelope,
} from "@/lib/types/api";

const MAX_ENTRIES = 50;

export type TraceRegistryRoute = "ask" | "chat";

export type TraceRegistryEntry = {
  trace_id: string;
  route: TraceRegistryRoute;
  /** Agent 2 chat session id when `route === "chat"`. */
  session_id?: string;
  startedAt: string;
  reasoning_summary?: string;
};

export type RemoteTraceSummary = {
  trace_id: string;
  route?: string;
  started_at?: string;
  session_id?: string;
  agent_session_id?: string;
  system_type?: string;
  turn_id?: string;
  turn_index?: number;
  user_message?: string;
  final_status?: string;
};

export type TraceRegistryContextValue = {
  entries: TraceRegistryEntry[];
  /** Optional server list (`GET /api/debug/traces`); empty if unavailable. */
  remoteSummaries: RemoteTraceSummary[];
  remoteListLoaded: boolean;
  /** Last embedded `trace` envelope from a successful ask/chat (memory + `last_trace_payload`). */
  lastEmbeddedTrace: TraceEnvelope | null;
  registerFromAskSuccess: (response: AskResponse) => void;
  registerFromChatSuccess: (response: ChatResponse) => void;
  refreshRemoteTraces: () => Promise<void>;
};

export const TraceRegistryContext =
  createContext<TraceRegistryContextValue | null>(null);

function readLastEmbeddedFromStorage(): TraceEnvelope | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(SESSION_STORAGE_KEYS.lastTracePayload);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    const t = traceEnvelopeSchema.safeParse(parsed);
    return t.success ? t.data : null;
  } catch {
    return null;
  }
}

function persistLastEmbedded(trace: TraceEnvelope) {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(
      SESSION_STORAGE_KEYS.lastTracePayload,
      JSON.stringify(trace),
    );
  } catch {
    /* ignore quota */
  }
}

function mergeEntry(
  prev: TraceRegistryEntry[],
  entry: TraceRegistryEntry,
): TraceRegistryEntry[] {
  const rest = prev.filter((e) => e.trace_id !== entry.trace_id);
  return [entry, ...rest].slice(0, MAX_ENTRIES);
}

export function TraceRegistryProvider({ children }: { children: ReactNode }) {
  const [entries, setEntries] = useState<TraceRegistryEntry[]>([]);
  const [lastEmbeddedTrace, setLastEmbeddedTrace] =
    useState<TraceEnvelope | null>(null);
  const [remoteSummaries, setRemoteSummaries] = useState<RemoteTraceSummary[]>(
    [],
  );
  const [remoteListLoaded, setRemoteListLoaded] = useState(false);

  const registerFromAskSuccess = useCallback((response: AskResponse) => {
    const trace = response.trace;
    if (!trace?.trace_id) return;
    const entry: TraceRegistryEntry = {
      trace_id: trace.trace_id,
      route: "ask",
      startedAt: new Date().toISOString(),
      reasoning_summary: trace.reasoning_summary,
    };
    setEntries((prev) => mergeEntry(prev, entry));
    setLastEmbeddedTrace(trace);
    persistLastEmbedded(trace);
  }, []);

  const registerFromChatSuccess = useCallback((response: ChatResponse) => {
    const trace = response.trace;
    if (!trace?.trace_id) return;
    const entry: TraceRegistryEntry = {
      trace_id: trace.trace_id,
      route: "chat",
      session_id: response.session_id,
      startedAt: new Date().toISOString(),
      reasoning_summary: trace.reasoning_summary,
    };
    setEntries((prev) => mergeEntry(prev, entry));
    setLastEmbeddedTrace(trace);
    persistLastEmbedded(trace);
  }, []);

  const refreshRemoteTraces = useCallback(async () => {
    try {
      const data = await fetchDebugTracesList();
      setRemoteSummaries(data?.data ?? []);
    } catch {
      setRemoteSummaries([]);
    } finally {
      setRemoteListLoaded(true);
    }
  }, []);

  useEffect(() => {
    setLastEmbeddedTrace(readLastEmbeddedFromStorage());
  }, []);

  useEffect(() => {
    void refreshRemoteTraces();
  }, [refreshRemoteTraces]);

  const value = useMemo(
    (): TraceRegistryContextValue => ({
      entries,
      remoteSummaries,
      remoteListLoaded,
      lastEmbeddedTrace,
      registerFromAskSuccess,
      registerFromChatSuccess,
      refreshRemoteTraces,
    }),
    [
      entries,
      remoteSummaries,
      remoteListLoaded,
      lastEmbeddedTrace,
      registerFromAskSuccess,
      registerFromChatSuccess,
      refreshRemoteTraces,
    ],
  );

  return (
    <TraceRegistryContext.Provider value={value}>
      {children}
    </TraceRegistryContext.Provider>
  );
}

export function useTraceRegistry(): TraceRegistryContextValue {
  const ctx = useContext(TraceRegistryContext);
  if (!ctx) {
    throw new Error("useTraceRegistry must be used within TraceRegistryProvider");
  }
  return ctx;
}

export function useTraceRegistryOptional(): TraceRegistryContextValue | null {
  return useContext(TraceRegistryContext);
}
