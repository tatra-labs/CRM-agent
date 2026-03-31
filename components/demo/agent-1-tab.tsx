"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { AgentObservationShortcut } from "@/components/demo/agent-observation-shortcut";
import { useDemoCompanies } from "@/components/demo/demo-companies-provider";
import { useDemoSettings } from "@/components/demo/demo-settings-provider";
import { useTraceRegistry } from "@/components/demo/trace-registry-provider";
import {
  ApiErrorAlert,
  DataDrawer,
  JsonCollapse,
} from "@/components/shared";
import { fetchAsk } from "@/lib/api/ask";
import { ApiRequestError } from "@/lib/api/client";
import { labelForCompanyId, normalizeScope } from "@/lib/demo/company-scope";
import {
  prependAgent1History,
  readAgent1History,
  type Agent1HistoryItem,
} from "@/lib/demo/agent1-history";
import {
  prependNewAgent1Session,
  readAgent1Sessions,
  upsertAgent1Session,
  type Agent1SessionMeta,
} from "@/lib/demo/agent1-sessions";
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
    return (
      <div className="agent1-tab__answerMarkdown">
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{answer}</ReactMarkdown>
      </div>
    );
  }
  if (typeof answer === "number" || typeof answer === "boolean") {
    return <p className="agent1-tab__answerText">{String(answer)}</p>;
  }
  if (typeof answer === "object" && !Array.isArray(answer)) {
    const record = answer as Record<string, unknown>;
    const markdownText =
      typeof record.text === "string"
        ? record.text
        : typeof record.answer === "string"
          ? record.answer
          : null;
    if (markdownText) {
      return (
        <div className="agent1-tab__answerMarkdown">
          <ReactMarkdown remarkPlugins={[remarkGfm]}>
            {markdownText}
          </ReactMarkdown>
          <div className="agent1-tab__answerJson">
            <JsonCollapse data={answer} label="answer_raw_json" defaultOpen={false} />
          </div>
        </div>
      );
    }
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

function extractTables(payload: unknown): Array<{
  kind: string;
  tcrcResultId: string | null;
  rowCount: number;
  columns: string[];
  rows: Array<Record<string, unknown>>;
}> {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return [];
  const tables = (payload as Record<string, unknown>).tables;
  if (!Array.isArray(tables)) return [];
  return tables
    .map((t) => {
      if (!t || typeof t !== "object" || Array.isArray(t)) return null;
      const o = t as Record<string, unknown>;
      const columns = Array.isArray(o.columns)
        ? o.columns.filter((c): c is string => typeof c === "string")
        : [];
      const rows = Array.isArray(o.rows)
        ? o.rows.filter(
            (r): r is Record<string, unknown> =>
              Boolean(r) && typeof r === "object" && !Array.isArray(r),
          )
        : [];
      return {
        kind: typeof o.kind === "string" ? o.kind : "table",
        tcrcResultId:
          typeof o.tcrc_result_id === "string" ? o.tcrc_result_id : null,
        rowCount: typeof o.row_count === "number" ? o.row_count : rows.length,
        columns,
        rows,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
}

export function Agent1Tab() {
  const { companies } = useDemoCompanies();
  const {
    getSessionCompanyScopeForApi,
    beginSessionLock,
    endSessionLock,
  } = useDemoSettings();
  const { registerFromAskSuccess } = useTraceRegistry();

  const [sessions, setSessions] = useState<Agent1SessionMeta[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [history, setHistory] = useState<Agent1HistoryItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerPayload, setDrawerPayload] = useState<unknown>(null);
  const [drawerTitle, setDrawerTitle] = useState("Structured data");
  const [drawerSubtitle, setDrawerSubtitle] = useState("ui_payload from /api/ask");

  useEffect(() => {
    const sessionList = readAgent1Sessions();
    const h = readAgent1History();
    if (sessionList.length === 0) {
      const { sessions: next, id } = prependNewAgent1Session([]);
      setSessions(next);
      setActiveSessionId(id);
    } else {
      setSessions(sessionList);
      setActiveSessionId(sessionList[0].id);
    }
    setHistory(h);
    setActiveId(null);
  }, []);

  useEffect(() => {
    if (!activeSessionId) return;
    const inSession = history.filter((h) => h.sessionId === activeSessionId);
    setActiveId(inSession[0]?.id ?? null);
  }, [activeSessionId, history]);

  useEffect(() => {
    if (!activeSessionId) return;
    const meta = sessions.find((s) => s.id === activeSessionId);
    if (meta?.frozenScope !== undefined) {
      beginSessionLock(activeSessionId, normalizeScope(meta.frozenScope));
    } else {
      endSessionLock();
    }
  }, [activeSessionId, sessions, beginSessionLock, endSessionLock]);

  const historyForSession = useMemo(
    () => history.filter((h) => h.sessionId === activeSessionId),
    [history, activeSessionId],
  );

  const activeItem = useMemo(
    () => historyForSession.find((h) => h.id === activeId) ?? null,
    [historyForSession, activeId],
  );

  const activeSessionMeta = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) ?? null,
    [sessions, activeSessionId],
  );

  const scopeLabels = useMemo(() => {
    const scope = activeSessionMeta?.frozenScope ?? [];
    if (scope.length === 0) return ["none"];
    return scope.map((id) => labelForCompanyId(id, companies));
  }, [activeSessionMeta?.frozenScope, companies]);

  const onSend = useCallback(async () => {
    const q = draft.trim();
    if (!q || loading || !activeSessionId) return;
    setLoading(true);
    setError(null);
    try {
      const scope = getSessionCompanyScopeForApi();
      const body = {
        session_id: activeSessionId,
        question: q,
        session_company_scope: scope,
      };
      const response = await fetchAsk(body);
      registerFromAskSuccess(response);
      const frozen = normalizeScope(response.trace?.session_company_scope ?? scope);
      beginSessionLock(activeSessionId, frozen);

      const item: Agent1HistoryItem = {
        id: crypto.randomUUID(),
        sessionId: activeSessionId,
        at: new Date().toISOString(),
        question: q,
        response,
      };
      setHistory((prev) => prependAgent1History(item, prev));
      setActiveId(item.id);
      setSessions((prev) => {
        const existing = prev.find((s) => s.id === activeSessionId);
        const title = existing?.title ?? truncate(q, 52);
        return upsertAgent1Session(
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
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  }, [
    draft,
    loading,
    activeSessionId,
    getSessionCompanyScopeForApi,
    registerFromAskSuccess,
    beginSessionLock,
  ]);

  const newSession = useCallback(() => {
    let newId = "";
    setSessions((prev) => {
      const { sessions: next, id } = prependNewAgent1Session(prev);
      newId = id;
      return next;
    });
    setActiveSessionId(newId);
    setActiveId(null);
    setDraft("");
    setError(null);
  }, []);

  const trace = activeItem?.response.trace;
  const tableBlocks = useMemo(
    () => extractTables(activeItem?.response.ui_payload),
    [activeItem?.response.ui_payload],
  );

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
          <div className="agent2-tab__sidebarHead">
            <h2 className="agent1-tab__sidebarTitle">Sessions</h2>
            <button
              type="button"
              className="agent2-tab__newSession"
              onClick={newSession}
            >
              New session
            </button>
          </div>
          {sessions.length === 0 ? (
            <p className="agent1-tab__muted">No sessions.</p>
          ) : (
            <ul className="agent1-tab__sidebarList">
              {sessions.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    className={
                      activeSessionId === s.id
                        ? "agent1-tab__sidebarBtn agent1-tab__sidebarBtn--active"
                        : "agent1-tab__sidebarBtn"
                    }
                    onClick={() => setActiveSessionId(s.id)}
                  >
                    <span className="agent1-tab__sidebarQ">
                      {s.title ?? `Session ${s.id.slice(0, 8)}…`}
                    </span>
                    <span className="agent1-tab__sidebarTime">
                      {s.lastActivityAt
                        ? new Date(s.lastActivityAt).toLocaleString()
                        : "New"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>

        <main className="agent1-tab__main">
          {activeSessionMeta ? (
            <p className="agent2-tab__sessionMeta">
              <code className="demo-shell__code">{activeSessionMeta.id}</code> ·{" "}
              accessible companies: <strong>{scopeLabels.join(", ")}</strong>
            </p>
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

          <div className="agent1-tab__thread" aria-live="polite">
            {!activeItem ? (
              <p className="agent1-tab__muted">
                Ask a question below, or select another session from the sidebar.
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
                  {tableBlocks.length > 0 ? (
                    <section className="agent1-tab__resultTableSection">
                      <h3 className="agent1-tab__evidenceTitle">Result preview</h3>
                      {tableBlocks.map((tb, idx) => (
                        <div key={`${tb.kind}-${tb.tcrcResultId ?? idx}`} className="agent1-tab__resultTableWrap">
                          <p className="agent1-tab__resultTableMeta">
                            <strong>{tb.kind.toUpperCase()}</strong>
                            {" · "}
                            rows: <strong>{tb.rowCount}</strong>
                            {tb.tcrcResultId ? (
                              <>
                                {" · "}cached result:{" "}
                                <code className="demo-shell__code">{tb.tcrcResultId}</code>
                              </>
                            ) : null}
                          </p>
                          <button
                            type="button"
                            className="agent1-tab__viewCachedBtn"
                            onClick={() => {
                              setDrawerTitle("Cached result");
                              setDrawerSubtitle(
                                tb.tcrcResultId
                                  ? `TCRC ${tb.tcrcResultId}`
                                  : `${tb.kind.toUpperCase()} preview`,
                              );
                              setDrawerPayload({
                                kind: tb.kind,
                                tcrc_result_id: tb.tcrcResultId,
                                row_count: tb.rowCount,
                                columns: tb.columns,
                                rows: tb.rows,
                              });
                              setDrawerOpen(true);
                            }}
                          >
                            View full cached result
                          </button>
                          <div className="agent1-tab__resultTableScroll">
                            <table className="agent1-tab__resultTable">
                              <thead>
                                <tr>
                                  {tb.columns.map((c) => (
                                    <th key={c}>{c}</th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                {tb.rows.map((row, ri) => (
                                  <tr key={ri}>
                                    {tb.columns.map((c) => (
                                      <td key={`${ri}-${c}`}>
                                        {row[c] == null ? "—" : String(row[c])}
                                      </td>
                                    ))}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      ))}
                    </section>
                  ) : null}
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
                        setDrawerTitle("Structured data");
                        setDrawerSubtitle("ui_payload from /api/ask");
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
              disabled={loading || !draft.trim() || !activeSessionId}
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
          setDrawerTitle("Structured data");
          setDrawerSubtitle("ui_payload from /api/ask");
        }}
        title={drawerTitle}
        subtitle={drawerSubtitle}
      >
        {drawerPayload !== null ? (
          <JsonCollapse data={drawerPayload} label="ui_payload" defaultOpen />
        ) : null}
      </DataDrawer>
    </div>
  );
}
