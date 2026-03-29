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
import { fetchAsk } from "@/lib/api/ask";
import { ApiRequestError } from "@/lib/api/client";
import {
  prependAgent1History,
  readAgent1History,
  type Agent1HistoryItem,
} from "@/lib/demo/agent1-history";
import { buildObservationHref } from "@/lib/demo/observation-links";

import type { AskResponse } from "@/lib/types/api";

function truncate(s: string, n: number): string {
  if (s.length <= n) return s;
  return `${s.slice(0, n - 1)}…`;
}

function AnswerBody({ answer }: { answer: unknown }) {
  if (answer === null || answer === undefined) {
    return <p className="agent1-tab__muted">—</p>;
  }
  if (typeof answer === "string") {
    return <p className="agent1-tab__answerText">{answer}</p>;
  }
  if (typeof answer === "number" || typeof answer === "boolean") {
    return <p className="agent1-tab__answerText">{String(answer)}</p>;
  }
  return (
    <div className="agent1-tab__answerJson">
      <JsonCollapse data={answer} label="answer" defaultOpen />
    </div>
  );
}

function hasUiPayload(payload: AskResponse["ui_payload"]): boolean {
  return payload !== null && payload !== undefined;
}

export function Agent1Tab() {
  const { getSessionCompanyScopeForApi } = useDemoSettings();
  const { registerFromAskSuccess } = useTraceRegistry();

  const [history, setHistory] = useState<Agent1HistoryItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerPayload, setDrawerPayload] = useState<unknown>(null);

  useEffect(() => {
    const h = readAgent1History();
    setHistory(h);
    setActiveId(h[0]?.id ?? null);
  }, []);

  const activeItem = useMemo(
    () => history.find((h) => h.id === activeId) ?? null,
    [history, activeId],
  );

  const onSend = useCallback(async () => {
    const q = draft.trim();
    if (!q || loading) return;
    setLoading(true);
    setError(null);
    try {
      const scope = getSessionCompanyScopeForApi();
      const body =
        scope.length > 0
          ? { question: q, session_company_scope: scope }
          : { question: q };
      const response = await fetchAsk(body);
      registerFromAskSuccess(response);

      const item: Agent1HistoryItem = {
        id: crypto.randomUUID(),
        at: new Date().toISOString(),
        question: q,
        response,
      };
      setHistory((prev) => prependAgent1History(item, prev));
      setActiveId(item.id);
      setDraft("");
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  }, [
    draft,
    loading,
    getSessionCompanyScopeForApi,
    registerFromAskSuccess,
  ]);

  const trace = activeItem?.response.trace;

  return (
    <div className="agent1-tab">
      <header className="agent1-tab__header">
        <h1 className="agent1-tab__title">Agent 1 (Ask)</h1>
        <p className="agent1-tab__lead">
          Part 2 — stateless analyst. Questions use{" "}
          <code className="demo-shell__code">session_company_scope</code> from
          the shell when companies are selected.
        </p>
        <AgentObservationShortcut variant="agent1" />
      </header>

      <div className="agent1-tab__layout">
        <aside className="agent1-tab__sidebar" aria-label="Recent asks">
          <h2 className="agent1-tab__sidebarTitle">Recent asks</h2>
          {history.length === 0 ? (
            <p className="agent1-tab__muted">No asks yet.</p>
          ) : (
            <ul className="agent1-tab__sidebarList">
              {history.map((h) => (
                <li key={h.id}>
                  <button
                    type="button"
                    className={
                      activeId === h.id
                        ? "agent1-tab__sidebarBtn agent1-tab__sidebarBtn--active"
                        : "agent1-tab__sidebarBtn"
                    }
                    onClick={() => setActiveId(h.id)}
                  >
                    <span className="agent1-tab__sidebarQ">
                      {truncate(h.question, 72)}
                    </span>
                    <span className="agent1-tab__sidebarTime">
                      {new Date(h.at).toLocaleString()}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>

        <main className="agent1-tab__main">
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

          <div className="agent1-tab__thread" aria-live="polite">
            {!activeItem ? (
              <p className="agent1-tab__muted">
                Ask a question below, or pick a recent ask from the sidebar.
              </p>
            ) : (
              <>
                <div className="agent1-tab__bubble agent1-tab__bubble--user">
                  <div className="agent1-tab__bubbleLabel">You</div>
                  <p className="agent1-tab__bubbleText">{activeItem.question}</p>
                </div>
                <div className="agent1-tab__bubble agent1-tab__bubble--asst">
                  <div className="agent1-tab__bubbleLabel">Analyst</div>
                  <AnswerBody answer={activeItem.response.answer} />
                  {activeItem.response.evidence_summary ? (
                    <section className="agent1-tab__evidence">
                      <h3 className="agent1-tab__evidenceTitle">
                        Evidence summary
                      </h3>
                      <p className="agent1-tab__evidenceText">
                        {activeItem.response.evidence_summary}
                      </p>
                    </section>
                  ) : null}
                  {trace ? (
                    <section className="agent1-tab__trace">
                      <h3 className="agent1-tab__traceTitle">Trace</h3>
                      <ul className="agent1-tab__traceList">
                        <li>
                          <code className="demo-shell__code">trace_id</code>:{" "}
                          {trace.trace_id}
                        </li>
                        {trace.latency_ms !== undefined ? (
                          <li>
                            latency:{" "}
                            <strong>{trace.latency_ms}</strong> ms
                          </li>
                        ) : null}
                        {trace.reasoning_summary ? (
                          <li>
                            reasoning: {trace.reasoning_summary}
                          </li>
                        ) : null}
                        {trace.langfuse_url ? (
                          <li>
                            <a
                              href={trace.langfuse_url}
                              target="_blank"
                              rel="noreferrer"
                              className="agent1-tab__external"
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
                                agent: "1",
                              })}
                              className="agent1-tab__obsLink"
                            >
                              Open in Observation
                            </Link>
                          </li>
                        ) : null}
                      </ul>
                    </section>
                  ) : null}
                  {hasUiPayload(activeItem.response.ui_payload) ? (
                    <button
                      type="button"
                      className="agent1-tab__openData"
                      onClick={() => {
                        setDrawerPayload(activeItem.response.ui_payload);
                        setDrawerOpen(true);
                      }}
                    >
                      Open data
                    </button>
                  ) : null}
                </div>
              </>
            )}
          </div>

          <form
            className="agent1-tab__composer"
            onSubmit={(e) => {
              e.preventDefault();
              void onSend();
            }}
          >
            <label className="agent1-tab__composerLabel" htmlFor="agent1-q">
              Question
            </label>
            <textarea
              id="agent1-q"
              className="agent1-tab__textarea"
              rows={3}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="e.g. Show accounts in California with rank A…"
              disabled={loading}
            />
            <button
              type="submit"
              className="agent1-tab__send"
              disabled={loading || !draft.trim()}
            >
              {loading ? "Sending…" : "Send"}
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
        subtitle="ui_payload from /api/ask"
      >
        {drawerPayload !== null ? (
          <JsonCollapse data={drawerPayload} label="ui_payload" defaultOpen />
        ) : null}
      </DataDrawer>
    </div>
  );
}
