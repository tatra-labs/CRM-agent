"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ObservationTraceTree } from "@/components/demo/observation-trace-tree";
import { ObservationTrajectoryTimeline } from "@/components/demo/observation-trajectory-timeline";
import { useDemoCompanies } from "@/components/demo/demo-companies-provider";
import { useToast } from "@/components/demo/toast-provider";
import { useTraceRegistry } from "@/components/demo/trace-registry-provider";
import { ApiRequestError } from "@/lib/api/client";
import { fetchDebugTraceDetail } from "@/lib/api/debug-traces";
import { labelForCompanyId } from "@/lib/demo/company-scope";
import type { CompanyId, DebugTraceDetail, TraceEnvelope } from "@/lib/types/api";

function formatScope(
  ids: CompanyId[] | undefined,
  companies: ReturnType<typeof useDemoCompanies>["companies"],
): string {
  if (!ids?.length) return "—";
  return ids.map((id) => labelForCompanyId(id, companies)).join(", ");
}

function langfuseFromDetail(d: DebugTraceDetail): string | null {
  const v = (d as Record<string, unknown>).langfuse_url;
  return typeof v === "string" && v.length > 0 ? v : null;
}

type Props = {
  searchQuery: string;
};

/**
 * Loads `GET /api/debug/traces/:trace_id` when `trace_id` is in the URL; falls back
 * to embedded `trace` from the registry (`plan/frontend_plan.md` §10.2–10.4).
 */
export function ObservationTraceDetail({ searchQuery }: Props) {
  const { showToast } = useToast();
  const searchParams = useSearchParams();
  const traceId =
    searchParams.get("trace_id") ??
    searchParams.get("trace") ??
    undefined;
  const agent = searchParams.get("agent") ?? undefined;
  const sessionId = searchParams.get("session_id") ?? undefined;

  const { companies } = useDemoCompanies();
  const { lastEmbeddedTrace } = useTraceRegistry();
  const embeddedRef = useRef(lastEmbeddedTrace);
  embeddedRef.current = lastEmbeddedTrace;

  const [detail, setDetail] = useState<DebugTraceDetail | null>(null);
  const [embeddedFallback, setEmbeddedFallback] =
    useState<TraceEnvelope | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!traceId) {
      setDetail(null);
      setEmbeddedFallback(null);
      setError(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    setDetail(null);
    setEmbeddedFallback(null);

    (async () => {
      try {
        const d = await fetchDebugTraceDetail(traceId);
        if (!cancelled) {
          setDetail(d);
        }
      } catch (e) {
        if (cancelled) return;
        const msg =
          e instanceof ApiRequestError
            ? `${e.status} ${e.message}`
            : e instanceof Error
              ? e.message
              : "Failed to load trace";
        setError(msg);
        const emb = embeddedRef.current;
        if (emb?.trace_id === traceId) {
          setEmbeddedFallback(emb);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [traceId]);

  const exportPayload = useMemo(() => {
    if (detail) return detail;
    if (embeddedFallback) return { embedded_trace: embeddedFallback };
    return null;
  }, [detail, embeddedFallback]);

  const downloadJson = useCallback(() => {
    if (!exportPayload) return;
    const blob = new Blob([JSON.stringify(exportPayload, null, 2)], {
      type: "application/json",
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `trace-${traceId ?? "export"}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    showToast("Trace JSON download started.", "success");
  }, [exportPayload, traceId, showToast]);

  if (!traceId) {
    return (
      <section className="obs-trace-detail" aria-label="Trace detail">
        <p className="obs-trace-detail__hint">
          Add <code className="demo-shell__code">trace_id</code> to the URL, or
          pick a run from the list — for example{" "}
          <code className="demo-shell__code">
            /demo/observation?trace_id=…&amp;agent=1
          </code>
          .
        </p>
      </section>
    );
  }

  const detailLangfuse = detail ? langfuseFromDetail(detail) : null;

  return (
    <section className="obs-trace-detail" aria-label="Trace detail">
      <div className="obs-trace-detail__head">
        <h2 className="obs-trace-detail__title">Trace metadata</h2>
        {exportPayload ? (
          <button
            type="button"
            className="obs-trace-detail__export"
            onClick={downloadJson}
          >
            Export JSON
          </button>
        ) : null}
      </div>

      {(agent || sessionId) && (
        <dl className="obs-trace-detail__dl obs-trace-detail__dl--link">
          <div>
            <dt>Deep link</dt>
            <dd>
              <code className="demo-shell__code">agent={agent ?? "—"}</code>
              {sessionId ? (
                <>
                  {" "}
                  ·{" "}
                  <code className="demo-shell__code">
                    session_id={sessionId}
                  </code>
                </>
              ) : null}
            </dd>
          </div>
        </dl>
      )}

      {loading ? (
        <p className="obs-trace-detail__loading">Loading trace…</p>
      ) : null}

      {error && !detail ? (
        <p className="obs-trace-detail__error" role="alert">
          {error}
          {embeddedFallback ? (
            <span className="obs-trace-detail__fallback-note">
              {" "}
              Showing embedded trace from the last ask/chat response.
            </span>
          ) : null}
        </p>
      ) : null}

      {detail ? (
        <dl className="obs-trace-detail__dl">
          <div>
            <dt>trace_id</dt>
            <dd>
              <code className="demo-shell__code">{detail.trace_id}</code>
            </dd>
          </div>
          <div>
            <dt>route</dt>
            <dd>{detail.route ?? "—"}</dd>
          </div>
          <div>
            <dt>session_id</dt>
            <dd>
              {detail.session_id ? (
                <code className="demo-shell__code">{detail.session_id}</code>
              ) : (
                "—"
              )}
            </dd>
          </div>
          <div>
            <dt>session_company_scope</dt>
            <dd>{formatScope(detail.session_company_scope, companies)}</dd>
          </div>
          <div>
            <dt>started_at</dt>
            <dd>{detail.started_at ?? "—"}</dd>
          </div>
          <div>
            <dt>total_latency_ms</dt>
            <dd>
              {detail.total_latency_ms !== undefined
                ? String(detail.total_latency_ms)
                : "—"}
            </dd>
          </div>
          {detailLangfuse ? (
            <div>
              <dt>Langfuse</dt>
              <dd>
                <a
                  href={detailLangfuse}
                  target="_blank"
                  rel="noreferrer"
                  className="obs-trace-detail__external"
                >
                  Open
                </a>
              </dd>
            </div>
          ) : null}
        </dl>
      ) : null}

      {!detail && embeddedFallback ? (
        <dl className="obs-trace-detail__dl">
          <div>
            <dt>trace_id</dt>
            <dd>
              <code className="demo-shell__code">
                {embeddedFallback.trace_id}
              </code>
            </dd>
          </div>
          <div>
            <dt>session_company_scope</dt>
            <dd>
              {formatScope(embeddedFallback.session_company_scope, companies)}
            </dd>
          </div>
          <div>
            <dt>latency_ms</dt>
            <dd>
              {embeddedFallback.latency_ms !== undefined
                ? String(embeddedFallback.latency_ms)
                : "—"}
            </dd>
          </div>
          <div>
            <dt>reasoning_summary</dt>
            <dd className="obs-trace-detail__pre">
              {embeddedFallback.reasoning_summary ?? "—"}
            </dd>
          </div>
          {embeddedFallback.langfuse_url ? (
            <div>
              <dt>Langfuse</dt>
              <dd>
                <a
                  href={embeddedFallback.langfuse_url}
                  target="_blank"
                  rel="noreferrer"
                  className="obs-trace-detail__external"
                >
                  Open
                </a>
              </dd>
            </div>
          ) : null}
        </dl>
      ) : null}

      <ObservationTraceTree
        detail={detail}
        embedded={!detail ? embeddedFallback : null}
        searchQuery={searchQuery}
      />
      {detail ? <ObservationTrajectoryTimeline detail={detail} /> : null}
    </section>
  );
}
