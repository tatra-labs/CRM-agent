"use client";

import { useMemo, useState } from "react";

import { useDemoSettings } from "@/components/demo/demo-settings-provider";
import {
  ApiErrorAlert,
  DataDrawer,
  EmptyState,
  JsonCollapse,
  SkeletonTableRow,
} from "@/components/shared";
import { useAccounts } from "@/lib/hooks/use-accounts";
import { accountsToCsv, downloadCsv } from "@/lib/demo/accounts-csv";
import { ApiRequestError } from "@/lib/api/client";
import type { AccountRow } from "@/lib/types/api";

const PAGE_SIZE = 50;

function shortId(id: string): string {
  return id.length > 12 ? `${id.slice(0, 8)}…` : id;
}

function extSummary(ext: Record<string, unknown> | undefined): string {
  if (!ext || typeof ext !== "object") return "—";
  const n = Object.keys(ext).length;
  return n ? `${n} keys` : "—";
}

/** ISO timestamps from API — lineage (DB load/update), not CRM `last_activity`. */
function formatLineageTs(iso: string | null | undefined): string {
  if (iso == null || iso === "") return "—";
  const d = Date.parse(iso);
  if (Number.isNaN(d)) return iso;
  return new Date(d).toLocaleString();
}

export function DatabaseTab() {
  const { getSessionCompanyScopeForApi } = useDemoSettings();
  const scopeEmpty = getSessionCompanyScopeForApi().length === 0;

  const [pageOffset, setPageOffset] = useState(0);
  const [draftState, setDraftState] = useState("");
  const [draftRank, setDraftRank] = useState("");
  const [appliedState, setAppliedState] = useState<string | undefined>();
  const [appliedRank, setAppliedRank] = useState<string | undefined>();

  const { data, meta, loading, error, refetch } = useAccounts({
    limit: PAGE_SIZE,
    offset: pageOffset,
    state: appliedState,
    rank: appliedRank,
  });

  const [drawerRow, setDrawerRow] = useState<AccountRow | null>(null);
  const drawerOpen = drawerRow !== null;

  const total = meta?.total ?? 0;
  const from = total === 0 ? 0 : pageOffset + 1;
  const to = Math.min(pageOffset + PAGE_SIZE, total);
  const canPrev = pageOffset > 0;
  const canNext = pageOffset + PAGE_SIZE < total;

  const onApplyFilters = () => {
    setAppliedState(draftState.trim() || undefined);
    setAppliedRank(draftRank.trim() || undefined);
    setPageOffset(0);
  };

  const rangeLabel = useMemo(() => {
    if (loading && !meta) return "…";
    if (!meta) return "0";
    if (total === 0) return "0";
    return `${from}–${to} of ${total}`;
  }, [meta, loading, total, from, to]);

  const onExport = () => {
    if (!data.length) return;
    downloadCsv(
      `accounts-offset-${pageOffset}.csv`,
      accountsToCsv(data),
    );
  };

  return (
    <div className="database-tab">
      <header className="database-tab__header">
        <h1 className="database-tab__title">Database</h1>
        <p className="database-tab__lead">
          Normalized accounts from{" "}
          <code className="demo-shell__code">GET /api/accounts</code> — scope
          follows accessible companies in the shell (
          <code className="demo-shell__code">company_ids</code>).{" "}
          <strong>last_activity</strong> is CRM/source data;{" "}
          <strong>loaded</strong> / <strong>updated</strong> columns use{" "}
          <code className="demo-shell__code">created_at</code> /{" "}
          <code className="demo-shell__code">updated_at</code> from the API (
          <code className="demo-shell__code">source_filename</code> is the
          ingest CSV).
        </p>
      </header>

      {scopeEmpty ? (
        <p className="database-tab__scopeWarn" role="status">
          No companies in scope — request omits{" "}
          <code className="demo-shell__code">company_ids</code> (backend may
          return unscoped rows).
        </p>
      ) : null}

      <div className="database-tab__toolbar">
        <div className="database-tab__filters">
          <label className="demo-shell__field">
            <span className="demo-shell__fieldLabel">State</span>
            <input
              className="database-tab__input"
              value={draftState}
              onChange={(e) => setDraftState(e.target.value)}
              placeholder="Filter"
              aria-label="Filter by state"
            />
          </label>
          <label className="demo-shell__field">
            <span className="demo-shell__fieldLabel">Rank</span>
            <input
              className="database-tab__input"
              value={draftRank}
              onChange={(e) => setDraftRank(e.target.value)}
              placeholder="Filter"
              aria-label="Filter by rank"
            />
          </label>
          <button
            type="button"
            className="database-tab__btn"
            onClick={onApplyFilters}
          >
            Apply filters
          </button>
        </div>
        <div className="database-tab__toolbarRight">
          <span className="database-tab__meta">{rangeLabel}</span>
          <button
            type="button"
            className="database-tab__btn database-tab__btn--secondary"
            disabled={!data.length || loading}
            onClick={onExport}
          >
            Export CSV (this page)
          </button>
          <button
            type="button"
            className="database-tab__btn database-tab__btn--secondary"
            onClick={() => void refetch()}
            disabled={loading}
          >
            Refresh
          </button>
        </div>
      </div>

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

      <div className="database-tab__tableWrap">
        {loading ? (
          <div className="database-tab__skeleton" aria-hidden>
            {Array.from({ length: 6 }, (_, i) => (
              <SkeletonTableRow key={i} cells={16} />
            ))}
          </div>
        ) : !data.length ? (
          <EmptyState
            title="No rows"
            description="No accounts returned for this scope and filters. Adjust filters or company scope and refresh."
          />
        ) : (
          <table className="database-tab__table">
            <thead>
              <tr>
                <th scope="col">id</th>
                <th scope="col">company</th>
                <th scope="col">account_name</th>
                <th scope="col">owner</th>
                <th scope="col">rank</th>
                <th scope="col">last_activity</th>
                <th scope="col">state</th>
                <th scope="col">segment</th>
                <th scope="col">category</th>
                <th scope="col">territory</th>
                <th scope="col">extensions</th>
                <th scope="col">ingest_job_id</th>
                <th scope="col">source_file</th>
                <th scope="col">loaded (DB)</th>
                <th scope="col">updated (DB)</th>
                <th scope="col"> </th>
              </tr>
            </thead>
            <tbody>
              {data.map((row) => (
                <tr key={row.id} className="database-tab__row">
                  <td>
                    <code className="demo-shell__code">{shortId(row.id)}</code>
                  </td>
                  <td title={row.company_name ?? undefined}>
                    {row.company_name ?? "—"}
                  </td>
                  <td>{row.account_name}</td>
                  <td>{row.owner ?? "—"}</td>
                  <td>{row.rank ?? "—"}</td>
                  <td>{row.last_activity ?? "—"}</td>
                  <td>{row.state ?? "—"}</td>
                  <td>{row.segment ?? "—"}</td>
                  <td>{row.category ?? "—"}</td>
                  <td>{row.territory ?? "—"}</td>
                  <td>{extSummary(row.extensions)}</td>
                  <td>
                    {row.ingest_job_id ? (
                      <code className="demo-shell__code">
                        {shortId(row.ingest_job_id)}
                      </code>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td title={row.source_filename ?? undefined}>
                    {row.source_filename ? (
                      <span className="database-tab__filename">
                        {row.source_filename.length > 40
                          ? `${row.source_filename.slice(0, 37)}…`
                          : row.source_filename}
                      </span>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td>{formatLineageTs(row.created_at)}</td>
                  <td>{formatLineageTs(row.updated_at)}</td>
                  <td>
                    <button
                      type="button"
                      className="database-tab__rowOpen"
                      onClick={() => setDrawerRow(row)}
                    >
                      Open
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {!loading && meta ? (
        <nav className="database-tab__pager" aria-label="Pagination">
          <button
            type="button"
            className="database-tab__btn database-tab__btn--secondary"
            disabled={!canPrev}
            onClick={() => setPageOffset((o) => Math.max(0, o - PAGE_SIZE))}
          >
            Previous
          </button>
          <span className="database-tab__pageInfo">
            Page {Math.floor(pageOffset / PAGE_SIZE) + 1} · {PAGE_SIZE} / page
          </span>
          <button
            type="button"
            className="database-tab__btn database-tab__btn--secondary"
            disabled={!canNext}
            onClick={() => setPageOffset((o) => o + PAGE_SIZE)}
          >
            Next
          </button>
        </nav>
      ) : null}

      <DataDrawer
        open={drawerOpen}
        onClose={() => setDrawerRow(null)}
        title={drawerRow?.account_name ?? "Account"}
        subtitle={drawerRow ? `id · ${drawerRow.id}` : undefined}
      >
        {drawerRow ? (
          <div className="database-tab__drawerBody">
            <dl className="database-tab__dl">
              <div>
                <dt>id</dt>
                <dd>
                  <code className="demo-shell__code">{drawerRow.id}</code>
                </dd>
              </div>
              <div>
                <dt>company</dt>
                <dd>{drawerRow.company_name ?? "—"}</dd>
              </div>
              <div>
                <dt>account_name</dt>
                <dd>{drawerRow.account_name}</dd>
              </div>
              <div>
                <dt>owner</dt>
                <dd>{drawerRow.owner ?? "—"}</dd>
              </div>
              <div>
                <dt>rank</dt>
                <dd>{drawerRow.rank ?? "—"}</dd>
              </div>
              <div>
                <dt>last_activity</dt>
                <dd>{drawerRow.last_activity ?? "—"}</dd>
              </div>
              <div>
                <dt>state</dt>
                <dd>{drawerRow.state ?? "—"}</dd>
              </div>
              <div>
                <dt>segment</dt>
                <dd>{drawerRow.segment ?? "—"}</dd>
              </div>
              <div>
                <dt>category</dt>
                <dd>{drawerRow.category ?? "—"}</dd>
              </div>
              <div>
                <dt>territory</dt>
                <dd>{drawerRow.territory ?? "—"}</dd>
              </div>
              <div>
                <dt>ingest_job_id</dt>
                <dd>
                  {drawerRow.ingest_job_id ? (
                    <code className="demo-shell__code">
                      {drawerRow.ingest_job_id}
                    </code>
                  ) : (
                    "—"
                  )}
                </dd>
              </div>
              <div>
                <dt>source_filename</dt>
                <dd>
                  {drawerRow.source_filename ? (
                    <code className="demo-shell__code">
                      {drawerRow.source_filename}
                    </code>
                  ) : (
                    "—"
                  )}
                </dd>
              </div>
              <div>
                <dt>created_at (loaded into DB)</dt>
                <dd>{formatLineageTs(drawerRow.created_at)}</dd>
              </div>
              <div>
                <dt>updated_at (last DB write)</dt>
                <dd>{formatLineageTs(drawerRow.updated_at)}</dd>
              </div>
            </dl>
            {drawerRow.extensions &&
            Object.keys(drawerRow.extensions).length > 0 ? (
              <section className="database-tab__jsonBlock">
                <h3 className="database-tab__jsonTitle">extensions</h3>
                <JsonCollapse data={drawerRow.extensions} label="extensions" />
              </section>
            ) : null}
            {drawerRow.field_metadata_snapshot &&
            Object.keys(drawerRow.field_metadata_snapshot).length > 0 ? (
              <section className="database-tab__jsonBlock">
                <h3 className="database-tab__jsonTitle">
                  field_metadata_snapshot
                </h3>
                <JsonCollapse
                  data={drawerRow.field_metadata_snapshot}
                  label="field_metadata_snapshot"
                />
              </section>
            ) : null}
          </div>
        ) : null}
      </DataDrawer>
    </div>
  );
}
