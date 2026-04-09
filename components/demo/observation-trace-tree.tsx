"use client";

import { useCallback, useMemo, useState } from "react";

import { useToast } from "@/components/demo/toast-provider";
import { DataDrawer, JsonCollapse } from "@/components/shared";

import type {
  DebugTraceDetail,
  ToolResultDigest,
  TraceEnvelope,
} from "@/lib/types/api";

type Props = {
  detail: DebugTraceDetail | null;
  embedded: TraceEnvelope | null;
  searchQuery: string;
};

const TREE_KEYS: string[] = [
  "langgraph",
  "model_calls",
  "tool_calls",
  "statistics",
  "trajectory",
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

function safeStringify(data: unknown): string {
  try {
    return JSON.stringify(data);
  } catch {
    return "";
  }
}

/** Light heuristic for `doc/frontend-design.md` §9.3 (errors / retries). */
function blockToneClass(data: unknown): string {
  const s = safeStringify(data).toLowerCase();
  if (
    s.includes('"error"') ||
    s.includes('"err"') ||
    s.includes("failed") ||
    s.includes("exception")
  ) {
    return "obs-trace-tree__block--error";
  }
  if (s.includes("retry")) {
    return "obs-trace-tree__block--retry";
  }
  return "";
}

/** Heuristic: tabular / full rows belong in drawer (`doc/frontend-design.md` §10.1). */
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

function getDigestsFromDetail(detail: DebugTraceDetail): ToolResultDigest[] | null {
  const raw = (detail as Record<string, unknown>).digests;
  if (!Array.isArray(raw) || raw.length === 0) return null;
  return raw as ToolResultDigest[];
}

export function ObservationTraceTree({
  detail,
  embedded,
  searchQuery,
}: Props) {
  const { showToast } = useToast();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerPayload, setDrawerPayload] = useState<unknown>(null);
  const [drawerTitle, setDrawerTitle] = useState("Payload");

  const openDrawer = useCallback((title: string, payload: unknown) => {
    setDrawerTitle(title);
    setDrawerPayload(payload);
    setDrawerOpen(true);
  }, []);

  const copyJson = useCallback(
    async (label: string, data: unknown) => {
      try {
        const text = safeStringify(data);
        await navigator.clipboard.writeText(text);
        showToast(`Copied ${label} to clipboard`, "success");
      } catch {
        showToast("Could not copy to clipboard", "error");
      }
    },
    [showToast],
  );

  const detailDigests = useMemo(
    () => (detail ? getDigestsFromDetail(detail) : null),
    [detail],
  );

  const filteredDetailDigests = useMemo(() => {
    if (!detailDigests) return null;
    const q = searchQuery;
    const filtered = detailDigests.filter((d) => matchesSearch(d, q));
    return filtered.length > 0 ? filtered : null;
  }, [detailDigests, searchQuery]);

  const sections = useMemo(() => {
    if (!detail) return [];
    const q = searchQuery;
    return TREE_KEYS.map((key) => {
      const data = (detail as Record<string, unknown>)[key];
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
  const filteredEmbeddedDigests = useMemo(() => {
    if (!embeddedDigests?.length) return null;
    const q = searchQuery;
    const filtered = embeddedDigests.filter((d) => matchesSearch(d, q));
    return filtered.length > 0 ? filtered : null;
  }, [embeddedDigests, searchQuery]);

  const showEmbeddedDigestList =
    !detail &&
    embedded &&
    filteredEmbeddedDigests &&
    filteredEmbeddedDigests.length > 0;

  const showDetailDigestList =
    detail &&
    filteredDetailDigests &&
    filteredDetailDigests.length > 0;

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
        <>
          {showDetailDigestList ? (
            <div className="obs-trace-tree__digests obs-trace-tree__digests--detail">
              <div className="obs-trace-tree__blockHead">
                <span className="obs-trace-tree__blockLabel">digests</span>
                <button
                  type="button"
                  className="obs-trace-tree__copyBtn"
                  onClick={() =>
                    void copyJson("digests", filteredDetailDigests)
                  }
                >
                  Copy JSON
                </button>
              </div>
              <ul className="obs-trace-tree__digestList">
                {filteredDetailDigests.map((d, i) => (
                  <li key={i} className="obs-trace-tree__digestItem">
                    <div
                      className={`obs-trace-tree__block ${blockToneClass(d)}`}
                    >
                      <div className="obs-trace-tree__blockHead">
                        <span className="obs-trace-tree__blockLabel">
                          {d.tool ?? `digest_${i}`}
                        </span>
                        <button
                          type="button"
                          className="obs-trace-tree__copyBtn"
                          onClick={() =>
                            void copyJson(d.tool ?? `digest_${i}`, d)
                          }
                        >
                          Copy JSON
                        </button>
                      </div>
                      <JsonCollapse
                        data={d}
                        label={d.tool ?? `digest_${i}`}
                        defaultOpen={false}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ) : detailDigests && detailDigests.length > 0 && !filteredDetailDigests ? (
            <p className="obs-trace-tree__muted">
              No digests match the current search filter.
            </p>
          ) : null}

          <div className="obs-trace-tree__sections">
            {sections.length === 0 ? (
              <p className="obs-trace-tree__muted">
                No sections match the current search filter.
              </p>
            ) : (
              sections.map(({ key, data, rowLike }) => (
                <div
                  key={key}
                  className={`obs-trace-tree__block ${blockToneClass(data)}`}
                >
                  <div className="obs-trace-tree__blockHead">
                    <span className="obs-trace-tree__blockLabel">{key}</span>
                    <div className="obs-trace-tree__blockActions">
                      <button
                        type="button"
                        className="obs-trace-tree__copyBtn"
                        onClick={() => void copyJson(key, data)}
                      >
                        Copy JSON
                      </button>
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
                  </div>
                  <JsonCollapse data={data} label={key} defaultOpen={false} />
                </div>
              ))
            )}
          </div>
        </>
      ) : null}

      {showEmbeddedBlock && embedded ? (
        <div className="obs-trace-tree__embedded">
          <h4 className="obs-trace-tree__h4">Embedded trace (fallback)</h4>
          <p className="obs-trace-tree__muted">
            From <code className="demo-shell__code">last_trace_payload</code> when
            debug fetch is unavailable.
          </p>
          {showEmbeddedDigestList ? (
            <div className="obs-trace-tree__digests">
              <div className="obs-trace-tree__blockHead">
                <span className="obs-trace-tree__blockLabel">digests</span>
                <button
                  type="button"
                  className="obs-trace-tree__copyBtn"
                  onClick={() =>
                    void copyJson("digests", filteredEmbeddedDigests)
                  }
                >
                  Copy JSON
                </button>
              </div>
              <ul className="obs-trace-tree__digestList">
                {(filteredEmbeddedDigests ?? []).map((d, i) => (
                  <li key={i} className="obs-trace-tree__digestItem">
                    <div
                      className={`obs-trace-tree__block ${blockToneClass(d)}`}
                    >
                      <div className="obs-trace-tree__blockHead">
                        <span className="obs-trace-tree__blockLabel">
                          {d.tool ?? `digest_${i}`}
                        </span>
                        <button
                          type="button"
                          className="obs-trace-tree__copyBtn"
                          onClick={() =>
                            void copyJson(d.tool ?? `digest_${i}`, d)
                          }
                        >
                          Copy JSON
                        </button>
                      </div>
                      <JsonCollapse
                        data={d}
                        label={d.tool ?? `digest_${i}`}
                        defaultOpen={false}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ) : embeddedDigests && embeddedDigests.length > 0 && !filteredEmbeddedDigests ? (
            <p className="obs-trace-tree__muted">
              No digests match the current search filter.
            </p>
          ) : null}
          <div className="obs-trace-tree__blockHead">
            <span className="obs-trace-tree__blockLabel">
              full embedded trace
            </span>
            <button
              type="button"
              className="obs-trace-tree__copyBtn"
              onClick={() => void copyJson("embedded trace", embedded)}
            >
              Copy JSON
            </button>
          </div>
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
