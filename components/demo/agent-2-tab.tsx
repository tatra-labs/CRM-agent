"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

import { AgentObservationShortcut } from "@/components/demo/agent-observation-shortcut";
import { useDemoSettings } from "@/components/demo/demo-settings-provider";
import { useTraceRegistry } from "@/components/demo/trace-registry-provider";
import {
  ApiErrorAlert,
  DataDrawer,
  JsonCollapse,
} from "@/components/shared";
import { fetchChat, fetchChatHistory } from "@/lib/api/chat";
import { ApiRequestError } from "@/lib/api/client";
import {
  prependNewAgent2Session,
  readAgent2Sessions,
  upsertAgent2Session,
  type Agent2SessionMeta,
} from "@/lib/demo/agent2-sessions";
import { normalizeScope } from "@/lib/demo/company-scope";
import { buildObservationHref } from "@/lib/demo/observation-links";

import type { ChatMessage, ChatResponse } from "@/lib/types/api";

function truncate(s: string, n: number): string {
  if (s.length <= n) return s;
  return `${s.slice(0, n - 1)}…`;
}

function hasUiPayload(payload: ChatResponse["ui_payload"]): boolean {
  return payload !== null && payload !== undefined;
}

export function Agent2Tab() {
  const {
    getSessionCompanyScopeForApi,
    beginSessionLock,
    endSessionLock,
  } = useDemoSettings();
  const { registerFromChatSuccess } = useTraceRegistry();

  const [sessions, setSessions] = useState<Agent2SessionMeta[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [turnCount, setTurnCount] = useState<number | null>(null);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [loadingSend, setLoadingSend] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [draft, setDraft] = useState("");
  const [lastChatResponse, setLastChatResponse] = useState<ChatResponse | null>(
    null,
  );

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerPayload, setDrawerPayload] = useState<unknown>(null);

  useEffect(() => {
    const list = readAgent2Sessions();
    if (list.length === 0) {
      const { sessions: next, id } = prependNewAgent2Session([]);
      setSessions(next);
      setActiveSessionId(id);
    } else {
      setSessions(list);
      setActiveSessionId(list[0].id);
    }
  }, []);

  useEffect(() => {
    setLastChatResponse(null);
  }, [activeSessionId]);

  useEffect(() => {
    if (!activeSessionId) return;
    const meta = sessions.find((s) => s.id === activeSessionId);
    if (meta?.frozenScope !== undefined) {
      beginSessionLock(activeSessionId, normalizeScope(meta.frozenScope));
    } else {
      endSessionLock();
    }
  }, [activeSessionId, sessions, beginSessionLock, endSessionLock]);

  useEffect(() => {
    if (!activeSessionId) return;
    let cancelled = false;
    (async () => {
      setLoadingHistory(true);
      setError(null);
      try {
        const data = await fetchChatHistory(activeSessionId);
        if (!cancelled) {
          setMessages(data.messages);
          setTurnCount(data.meta.turn_count);
        }
      } catch (e) {
        if (!cancelled) {
          if (e instanceof ApiRequestError && e.status === 404) {
            setMessages([]);
            setTurnCount(0);
          } else {
            setError(e);
            setMessages([]);
            setTurnCount(null);
          }
        }
      } finally {
        if (!cancelled) setLoadingHistory(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeSessionId]);

  const activeMeta = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) ?? null,
    [sessions, activeSessionId],
  );

  const lastAssistantIndex = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === "assistant") return i;
    }
    return -1;
  }, [messages]);

  const onSend = useCallback(async () => {
    const text = draft.trim();
    if (!text || !activeSessionId || loadingSend) return;
    setLoadingSend(true);
    setError(null);
    try {
      const scope = getSessionCompanyScopeForApi();
      const body =
        scope.length > 0
          ? {
              session_id: activeSessionId,
              message: text,
              session_company_scope: scope,
            }
          : { session_id: activeSessionId, message: text };

      const response = await fetchChat(body);
      registerFromChatSuccess(response);
      setLastChatResponse(response);
      const sentAtIso = new Date().toISOString();
      const optimistic: ChatMessage[] = [
        { role: "user", content: text, created_at: sentAtIso },
        {
          role: "assistant",
          content: response.assistant_message,
          created_at: sentAtIso,
        },
      ];
      setMessages((prev) => [...prev, ...optimistic]);
      setTurnCount((prev) => (typeof prev === "number" ? prev + 1 : 1));

      const frozen = normalizeScope(
        response.trace?.session_company_scope ?? scope,
      );
      beginSessionLock(response.session_id, frozen);

      setSessions((prev) => {
        const existing = prev.find((s) => s.id === activeSessionId);
        const title = existing?.title ?? truncate(text, 52);
        return upsertAgent2Session(
          {
            id: activeSessionId,
            createdAt: existing?.createdAt ?? new Date().toISOString(),
            frozenScope: frozen,
            lastActivityAt: new Date().toISOString(),
            title,
          },
          prev,
        );
      });
      setDraft("");

      try {
        const history = await fetchChatHistory(response.session_id);
        if (history.messages.length > 0) {
          setMessages(history.messages);
        }
        if (
          typeof history.meta.turn_count === "number" &&
          history.meta.turn_count > 0
        ) {
          setTurnCount(history.meta.turn_count);
        }
      } catch {
        // Keep optimistic messages visible even if history hydration fails.
      }
    } catch (e) {
      setError(e);
    } finally {
      setLoadingSend(false);
    }
  }, [
    draft,
    activeSessionId,
    loadingSend,
    getSessionCompanyScopeForApi,
    registerFromChatSuccess,
    beginSessionLock,
  ]);

  const newSession = useCallback(() => {
    let newId = "";
    setSessions((prev) => {
      const { sessions: next, id } = prependNewAgent2Session(prev);
      newId = id;
      return next;
    });
    setActiveSessionId(newId);
    setMessages([]);
    setTurnCount(null);
    setLastChatResponse(null);
    setDraft("");
    setError(null);
  }, []);

  const selectSession = useCallback((id: string) => {
    setActiveSessionId(id);
    setError(null);
  }, []);

  const trace = lastChatResponse?.trace;

  return (
    <div className="agent2-tab">
      <header className="agent2-tab__header">
        <h1 className="agent2-tab__title">Agent 2 (Chat)</h1>
        <p className="agent2-tab__lead">
          Part 3 — multi-turn chat. Company scope locks after the first server
          response for this <code className="demo-shell__code">session_id</code>
          .
        </p>
        <AgentObservationShortcut variant="agent2" />
      </header>

      <div className="agent2-tab__layout">
        <aside className="agent2-tab__sidebar" aria-label="Chat sessions">
          <div className="agent2-tab__sidebarHead">
            <h2 className="agent2-tab__sidebarTitle">Sessions</h2>
            <button
              type="button"
              className="agent2-tab__newSession"
              onClick={newSession}
            >
              New session
            </button>
          </div>
          {sessions.length === 0 ? (
            <p className="agent2-tab__muted">No sessions.</p>
          ) : (
            <ul className="agent2-tab__sidebarList">
              {sessions.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    className={
                      activeSessionId === s.id
                        ? "agent2-tab__sidebarBtn agent2-tab__sidebarBtn--active"
                        : "agent2-tab__sidebarBtn"
                    }
                    onClick={() => selectSession(s.id)}
                  >
                    <span className="agent2-tab__sidebarLabel">
                      {s.title ?? `Session ${s.id.slice(0, 8)}…`}
                    </span>
                    {s.lastActivityAt ? (
                      <span className="agent2-tab__sidebarTime">
                        {new Date(s.lastActivityAt).toLocaleString()}
                      </span>
                    ) : (
                      <span className="agent2-tab__sidebarTime">New</span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>

        <main className="agent2-tab__main">
          {activeMeta ? (
            <p className="agent2-tab__sessionMeta">
              <code className="demo-shell__code">{activeMeta.id}</code>
              {turnCount !== null ? (
                <>
                  {" "}
                  · turns: <strong>{turnCount}</strong>
                </>
              ) : null}
            </p>
          ) : null}

          <div className="agent2-tab__thread" aria-busy={loadingHistory}>
            {loadingHistory ? (
              <p className="agent2-tab__muted">Loading history…</p>
            ) : messages.length === 0 ? (
              <p className="agent2-tab__muted">
                No messages yet. Send a message to start this session.
              </p>
            ) : (
              messages.map((m, i) => (
                <div
                  key={`${activeSessionId}-${i}-${m.created_at ?? ""}-${m.role}`}
                  className={
                    m.role === "user"
                      ? "agent2-tab__bubble agent2-tab__bubble--user"
                      : "agent2-tab__bubble agent2-tab__bubble--asst"
                  }
                >
                  <div className="agent2-tab__bubbleLabel">
                    {m.role === "user" ? "You" : "Assistant"}
                  </div>
                  <p className="agent2-tab__bubbleText">{m.content}</p>
                  {m.created_at ? (
                    <p className="agent2-tab__bubbleTime">
                      {new Date(m.created_at).toLocaleString()}
                    </p>
                  ) : null}
                  {m.role === "assistant" &&
                  i === lastAssistantIndex &&
                  lastChatResponse &&
                  lastChatResponse.session_id === activeSessionId &&
                  lastChatResponse.assistant_message === m.content ? (
                    lastChatResponse.referent_id ? (
                      <p className="agent2-tab__referent">
                        <span className="agent2-tab__referentBadge">
                          referent_id
                        </span>{" "}
                        <code className="demo-shell__code">
                          {lastChatResponse.referent_id}
                        </code>
                      </p>
                    ) : null
                  ) : null}
                </div>
              ))
            )}
          </div>

          {trace &&
          lastChatResponse &&
          lastChatResponse.session_id === activeSessionId ? (
            <section className="agent2-tab__trace">
              <h3 className="agent2-tab__traceTitle">Last turn — trace</h3>
              <ul className="agent2-tab__traceList">
                <li>
                  <code className="demo-shell__code">trace_id</code>:{" "}
                  {trace.trace_id}
                </li>
                {trace.latency_ms !== undefined ? (
                  <li>
                    latency: <strong>{trace.latency_ms}</strong> ms
                  </li>
                ) : null}
                {trace.reasoning_summary ? (
                  <li>reasoning: {trace.reasoning_summary}</li>
                ) : null}
                {trace.langfuse_url ? (
                  <li>
                    <a
                      href={trace.langfuse_url}
                      target="_blank"
                      rel="noreferrer"
                      className="agent2-tab__external"
                    >
                      Langfuse
                    </a>
                  </li>
                ) : null}
                {trace.trace_id ? (
                  <li>
                    <Link
                      href={buildObservationHref({
                        traceId: trace.trace_id,
                        agent: "2",
                        sessionId: lastChatResponse.session_id,
                      })}
                      className="agent2-tab__obsLink"
                    >
                      Open in Observation
                    </Link>
                  </li>
                ) : null}
              </ul>
            </section>
          ) : null}

          {lastChatResponse &&
          lastChatResponse.session_id === activeSessionId &&
          hasUiPayload(lastChatResponse.ui_payload) ? (
            <button
              type="button"
              className="agent2-tab__openData"
              onClick={() => {
                setDrawerPayload(lastChatResponse.ui_payload);
                setDrawerOpen(true);
              }}
            >
              Open data
            </button>
          ) : null}

          {error ? (
            <ApiErrorAlert
              error={
                error instanceof ApiRequestError
                  ? error
                  : error instanceof Error
                    ? error
                    : new Error(String(error))
              }
            />
          ) : null}

          <form
            className="agent2-tab__composer"
            onSubmit={(e) => {
              e.preventDefault();
              void onSend();
            }}
          >
            <label className="agent2-tab__composerLabel" htmlFor="agent2-msg">
              Message
            </label>
            <textarea
              id="agent2-msg"
              className="agent2-tab__textarea"
              rows={3}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Follow up on prior context…"
              disabled={loadingSend || loadingHistory}
            />
            <button
              type="submit"
              className="agent2-tab__send"
              disabled={
                loadingSend || loadingHistory || !draft.trim() || !activeSessionId
              }
            >
              {loadingSend ? "Sending…" : "Send"}
            </button>
          </form>
        </main>
      </div>

      <DataDrawer
        open={drawerOpen}
        onClose={() => {
          setDrawerOpen(false);
          setDrawerPayload(null);
        }}
        title="Structured data"
        subtitle="ui_payload from /api/chat"
      >
        {drawerPayload !== null ? (
          <JsonCollapse data={drawerPayload} label="ui_payload" defaultOpen />
        ) : null}
      </DataDrawer>
    </div>
  );
}
