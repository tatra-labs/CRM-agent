"use client";

import { useCallback, useMemo, useState } from "react";

import { DataDrawer, JsonCollapse } from "@/components/shared";

import type { DebugTraceDetail, TraceEnvelope } from "@/lib/types/api";

type Props = {
  detail: DebugTraceDetail | null;
  embedded: TraceEnvelope | null;
  searchQuery: string;
};

const TREE_KEYS: (keyof DebugTraceDetail)[] = [
  "langgraph",
  "model_calls",
  "tool_calls",
  "statistics",
  "final_response",
];

function matchesSearch(data: unknown, q: string): boolean {
  if (!q.trim()) return true;
  try {
    return JSON.stringify(data).toLowerCase().includes(q.trim().toLowerCase());
  } catch {
    return false;
  }
}

/** Heuristic: tabular / full rows belong in drawer, not inlined (`doc/frontend-design.md` §10.1). */
function findRowLikePayload(obj: unknown): unknown | null {
  if (obj === null || obj === undefined) return null;
  if (Array.isArray(obj) && obj.length > 0 && typeof obj[0] === "object") {
    return obj;
  }
  if (typeof obj === "object") {
    const o = obj as Record<string, unknown>;
    if (Array.isArray(o.rows)) return o;
    if (o.ui_payload !== undefined) return o.ui_payload;
    if (Array.isArray(o.data) && o.data.length > 5) return o.data;
    for (const v of Object.values(o)) {
      const inner = findRowLikePayload(v);
      if (inner !== null) return inner;
    }
  }
  return null;
}

export function ObservationTraceTree({
  detail,
  embedded,
  searchQuery,
}: Props) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerPayload, setDrawerPayload] = useState<unknown>(null);
  const [drawerTitle, setDrawerTitle] = useState("Payload");

  const openDrawer = useCallback((title: string, payload: unknown) => {
    setDrawerTitle(title);
    setDrawerPayload(payload);
    setDrawerOpen(true);
  }, []);

  const sections = useMemo(() => {
    if (!detail) return [];
    const q = searchQuery;
    return TREE_KEYS.map((key) => {
      const data = detail[key];
      if (data === undefined || data === null) return null;
      if (!matchesSearch(data, q)) return null;
      const rowLike = findRowLikePayload(data);
      return { key, data, rowLike };
    }).filter(Boolean) as {
      key: string;
      data: unknown;
      rowLike: unknown | null;
    }[];
  }, [detail, searchQuery]);

  const embeddedDigests = embedded?.digests;
  const showEmbeddedBlock =
    embedded &&
    !detail &&
    (searchQuery.trim() === "" || matchesSearch(embedded, searchQuery));

  if (!detail && !embedded) {
    return null;
  }

  return (
    <div className="obs-trace-tree" aria-label="Trace tree">
      <h3 className="obs-trace-tree__title">Trace tree</h3>

      {detail ? (
        <div className="obs-trace-tree__sections">
          {sections.length === 0 ? (
            <p className="obs-trace-tree__muted">
              No sections match the current search filter.
            </p>
          ) : (
            sections.map(({ key, data, rowLike }) => (
              <div key={key} className="obs-trace-tree__block">
                <div className="obs-trace-tree__blockHead">
                  <span className="obs-trace-tree__blockLabel">{key}</span>
                  {rowLike !== null ? (
                    <button
                      type="button"
                      className="obs-trace-tree__drawerBtn"
                      onClick={() => openDrawer(String(key), rowLike)}
                    >
                      Open in Data drawer
                    </button>
                  ) : null}
                </div>
                <JsonCollapse data={data} label={key} defaultOpen={false} />
              </div>
            ))
          )}
        </div>
      ) : null}

      {showEmbeddedBlock && embedded ? (
        <div className="obs-trace-tree__embedded">
          <h4 className="obs-trace-tree__h4">Embedded trace (fallback)</h4>
          <p className="obs-trace-tree__muted">
            From <code className="demo-shell__code">last_trace_payload</code> when
            debug fetch is unavailable.
          </p>
          {embeddedDigests && embeddedDigests.length > 0 ? (
            <div className="obs-trace-tree__digests">
              <div className="obs-trace-tree__blockHead">
                <span className="obs-trace-tree__blockLabel">digests</span>
              </div>
              <ul className="obs-trace-tree__digestList">
                {embeddedDigests.map((d, i) => (
                  <li key={i} className="obs-trace-tree__digestItem">
                    <JsonCollapse
                      data={d}
                      label={d.tool ?? `digest_${i}`}
                      defaultOpen={false}
                    />
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <JsonCollapse
            data={embedded}
            label="full embedded trace"
            defaultOpen={false}
          />
        </div>
      ) : null}

      <DataDrawer
        open={drawerOpen}
        onClose={() => {
          setDrawerOpen(false);
          setDrawerPayload(null);
        }}
        title={drawerTitle}
        subtitle="Full rows / payload (not inlined in model context)"
      >
        {drawerPayload !== null ? (
          <JsonCollapse data={drawerPayload} label="data" defaultOpen />
        ) : null}
      </DataDrawer>
    </div>
  );
}
