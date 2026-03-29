"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";

import {
  ApiErrorAlert,
  JsonCollapse,
} from "@/components/shared";
import { fetchGraphStats, postGraphQuery } from "@/lib/api/graph";
import { ApiRequestError } from "@/lib/api/client";

import type { GraphStatsResponse } from "@/lib/types/api";

/** Server-side template ids (`doc/agent-design.md` §3.3) — extend when backend documents more. */
const GRAPH_TEMPLATE_OPTIONS = [
  {
    id: "graph_list_accounts_for_company",
    hint: "Template: company-scoped account listing",
  },
  {
    id: "graph_resolve_account_name_matches",
    hint: "Template: match_key / name resolution",
  },
  {
    id: "graph_session_referents",
    hint: "Template: session referents slice",
  },
] as const;

function isGraphExplorerEnabled(): boolean {
  const v = process.env.NEXT_PUBLIC_GRAPH_EXPLORER;
  return v === "true" || v === "1";
}

function GraphSubgraphDiagram() {
  return (
    <figure className="graph-tab__figure" aria-label="Neo4j CRM subgraph">
      <svg
        className="graph-tab__svg"
        viewBox="0 0 420 220"
        xmlns="http://www.w3.org/2000/svg"
        role="img"
      >
        <title>Company, Account, and AccountName nodes</title>
        <defs>
          <marker
            id="arrow"
            markerWidth="8"
            markerHeight="8"
            refX="6"
            refY="4"
            orient="auto"
          >
            <path d="M0,0 L8,4 L0,8 z" fill="var(--demo-muted)" />
          </marker>
        </defs>
        <rect
          x="140"
          y="12"
          width="140"
          height="44"
          rx="8"
          fill="var(--demo-surface)"
          stroke="var(--demo-border)"
          strokeWidth="1.5"
        />
        <text
          x="210"
          y="38"
          textAnchor="middle"
          fontSize="13"
          fontWeight="600"
          fill="var(--demo-text)"
        >
          Company
        </text>
        <text
          x="210"
          y="52"
          textAnchor="middle"
          fontSize="10"
          fill="var(--demo-muted)"
        >
          tenant_id
        </text>

        <rect
          x="118"
          y="108"
          width="184"
          height="52"
          rx="8"
          fill="var(--demo-bg)"
          stroke="var(--demo-accent-dim)"
          strokeWidth="1.5"
        />
        <text
          x="210"
          y="132"
          textAnchor="middle"
          fontSize="13"
          fontWeight="600"
          fill="var(--demo-text)"
        >
          Account
        </text>
        <text
          x="210"
          y="148"
          textAnchor="middle"
          fontSize="10"
          fill="var(--demo-muted)"
        >
          full row · account_row_id
        </text>

        <rect
          x="130"
          y="176"
          width="160"
          height="36"
          rx="8"
          fill="var(--demo-surface)"
          stroke="var(--demo-border)"
          strokeWidth="1.5"
        />
        <text
          x="210"
          y="198"
          textAnchor="middle"
          fontSize="12"
          fontWeight="600"
          fill="var(--demo-text)"
        >
          AccountName
        </text>

        <line
          x1="210"
          y1="56"
          x2="210"
          y2="108"
          stroke="var(--demo-muted)"
          strokeWidth="1.5"
          markerEnd="url(#arrow)"
        />
        <text x="222" y="88" fontSize="9" fill="var(--demo-accent)">
          BELONGS_TO
        </text>

        <line
          x1="210"
          y1="160"
          x2="210"
          y2="176"
          stroke="var(--demo-muted)"
          strokeWidth="1.5"
          markerEnd="url(#arrow)"
        />
        <text x="222" y="172" fontSize="9" fill="var(--demo-accent)">
          IDENTIFIED_BY
        </text>
      </svg>
      <figcaption className="graph-tab__figcaption">
        Postgres remains the system of record; Neo4j mirrors traversable structure (
        <code className="demo-shell__code">doc/design.md</code> §11).
      </figcaption>
    </figure>
  );
}

function StatValue({ value }: { value: unknown }) {
  if (value === null || value === undefined) {
    return <span className="graph-tab__muted">—</span>;
  }
  if (typeof value === "object") {
    return <JsonCollapse data={value} label="value" defaultOpen={false} />;
  }
  return <span>{String(value)}</span>;
}

export function GraphTab() {
  const explorer = useMemo(() => isGraphExplorerEnabled(), []);

  const [stats, setStats] = useState<GraphStatsResponse | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [statsError, setStatsError] = useState<unknown>(null);

  const [templateId, setTemplateId] = useState<string>(
    GRAPH_TEMPLATE_OPTIONS[0].id,
  );
  const [paramsJson, setParamsJson] = useState<string>("{}");
  const [queryLoading, setQueryLoading] = useState(false);
  const [queryError, setQueryError] = useState<unknown>(null);
  const [queryResult, setQueryResult] = useState<unknown>(null);

  useEffect(() => {
    if (!explorer) return;
    let cancelled = false;
    (async () => {
      setStatsLoading(true);
      setStatsError(null);
      try {
        const data = await fetchGraphStats();
        if (!cancelled) setStats(data ?? null);
      } catch (e) {
        if (!cancelled) setStatsError(e);
      } finally {
        if (!cancelled) setStatsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [explorer]);

  const onRunQuery = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      setQueryLoading(true);
      setQueryError(null);
      setQueryResult(null);
      try {
        let params: Record<string, unknown> | undefined;
        try {
          const parsed: unknown = JSON.parse(paramsJson);
          if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
            params = parsed as Record<string, unknown>;
          } else {
            throw new Error("Params must be a JSON object");
          }
        } catch (err) {
          throw err instanceof Error
            ? err
            : new Error("Invalid JSON in params");
        }
        const body =
          params && Object.keys(params).length > 0
            ? { template_id: templateId, params }
            : { template_id: templateId };
        const res = await postGraphQuery(body);
        setQueryResult(res);
      } catch (err) {
        setQueryError(err);
      } finally {
        setQueryLoading(false);
      }
    },
    [templateId, paramsJson],
  );

  const statEntries = useMemo(() => {
    if (!stats || typeof stats !== "object") return [];
    return Object.entries(stats as Record<string, unknown>).sort(([a], [b]) =>
      a.localeCompare(b),
    );
  }, [stats]);

  return (
    <article className="graph-tab">
      <header className="graph-tab__header">
        <h1 className="graph-tab__title">Graph (Neo4j)</h1>
        <p className="graph-tab__lead">
          CRM projection and traversals: <strong>Company</strong>,{" "}
          <strong>Account</strong> (full row), and <strong>AccountName</strong>{" "}
          (normalized identity). Full specification:{" "}
          <Link href="/demo/docs" className="graph-tab__inlineLink">
            Documentation
          </Link>{" "}
          → <code className="demo-shell__code">doc/design.md</code> §11.
        </p>
      </header>

      <section className="graph-tab__section" aria-labelledby="graph-principles">
        <h2 id="graph-principles" className="graph-tab__h2">
          Design principles
        </h2>
        <div className="graph-tab__tableWrap">
          <table className="graph-tab__table">
            <thead>
              <tr>
                <th scope="col">Principle</th>
                <th scope="col">Meaning</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Tenant isolation</td>
                <td>
                  Traversals are scoped by <code className="demo-shell__code">
                    tenant_id
                  </code>{" "}
                  from the server — never from raw user text alone.
                </td>
              </tr>
              <tr>
                <td>Identity vs row</td>
                <td>
                  One <code className="demo-shell__code">Account</code> node per
                  relational row; one <code className="demo-shell__code">
                    AccountName
                  </code>{" "}
                  per <code className="demo-shell__code">(tenant_id, match_key)</code>
                  .
                </td>
              </tr>
              <tr>
                <td>No secrets in graph</td>
                <td>
                  Business fields only — not API keys or auth credentials.
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="graph-tab__section" aria-labelledby="graph-diagram">
        <h2 id="graph-diagram" className="graph-tab__h2">
          Subgraph shape
        </h2>
        <GraphSubgraphDiagram />
      </section>

      <section className="graph-tab__section" aria-labelledby="graph-rel">
        <h2 id="graph-rel" className="graph-tab__h2">
          Relationships
        </h2>
        <div className="graph-tab__tableWrap">
          <table className="graph-tab__table">
            <thead>
              <tr>
                <th scope="col">Relationship</th>
                <th scope="col">From → To</th>
                <th scope="col">Meaning</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <code>BELONGS_TO</code>
                </td>
                <td>
                  <code>Account</code> → <code>Company</code>
                </td>
                <td>Row belongs to that company / tenant.</td>
              </tr>
              <tr>
                <td>
                  <code>IDENTIFIED_BY</code>
                </td>
                <td>
                  <code>Account</code> → <code>AccountName</code>
                </td>
                <td>Normalized name identity for that row.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="graph-tab__section" aria-labelledby="graph-map">
        <h2 id="graph-map" className="graph-tab__h2">
          Postgres ↔ Neo4j
        </h2>
        <div className="graph-tab__tableWrap">
          <table className="graph-tab__table">
            <thead>
              <tr>
                <th scope="col">Postgres</th>
                <th scope="col">Neo4j</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <code>companies.id</code>
                </td>
                <td>
                  <code>Company.tenant_id</code>
                </td>
              </tr>
              <tr>
                <td>
                  <code>accounts.id</code>
                </td>
                <td>
                  <code>Account.account_row_id</code>
                </td>
              </tr>
              <tr>
                <td>
                  <code>accounts.company_id</code>
                </td>
                <td>
                  <code>Account.tenant_id</code> +{" "}
                  <code>BELONGS_TO</code> → <code>Company</code>
                </td>
              </tr>
              <tr>
                <td>
                  <code>accounts.match_key</code>
                </td>
                <td>
                  <code>Account.match_key</code> +{" "}
                  <code>IDENTIFIED_BY</code> → <code>AccountName</code>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="graph-tab__p graph-tab__p--muted">
          Conversational memory (sessions, referents, preferences) layers on top
          with the same <code className="demo-shell__code">tenant_id</code>{" "}
          discipline — see <code className="demo-shell__code">
            doc/agent-design.md
          </code>
          .
        </p>
      </section>

      {explorer ? (
        <section
          className="graph-tab__section graph-tab__section--explorer"
          aria-labelledby="graph-explorer"
        >
          <h2 id="graph-explorer" className="graph-tab__h2">
            Explorer
          </h2>
          <p className="graph-tab__p graph-tab__p--muted">
            Enabled by <code className="demo-shell__code">
              NEXT_PUBLIC_GRAPH_EXPLORER=true
            </code>
            . Calls <code className="demo-shell__code">GET /api/graph/stats</code>{" "}
            and <code className="demo-shell__code">POST /api/graph/query</code>{" "}
            with <strong>template ids</strong> only — no free-text Cypher (
            <code className="demo-shell__code">doc/backend-design.md</code> §4.7).
          </p>

          <div className="graph-tab__explorerBlock">
            <h3 className="graph-tab__h3">Label / stats</h3>
            {statsLoading ? (
              <p className="graph-tab__muted">Loading stats…</p>
            ) : statsError ? (
              <ApiErrorAlert
                error={
                  statsError instanceof ApiRequestError
                    ? statsError
                    : statsError instanceof Error
                      ? statsError
                      : new Error(String(statsError))
                }
              />
            ) : statEntries.length === 0 ? (
              <p className="graph-tab__muted">No stats payload (empty object).</p>
            ) : (
              <ul className="graph-tab__statGrid">
                {statEntries.map(([k, v]) => (
                  <li key={k} className="graph-tab__statCard">
                    <div className="graph-tab__statKey">{k}</div>
                    <div className="graph-tab__statVal">
                      <StatValue value={v} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <form className="graph-tab__queryForm" onSubmit={onRunQuery}>
            <h3 className="graph-tab__h3">Template query</h3>
            <div className="graph-tab__field">
              <label className="graph-tab__label" htmlFor="graph-template">
                Template id
              </label>
              <select
                id="graph-template"
                className="graph-tab__select"
                value={templateId}
                onChange={(e) => setTemplateId(e.target.value)}
                disabled={queryLoading}
              >
                {GRAPH_TEMPLATE_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.id}
                  </option>
                ))}
              </select>
              <p className="graph-tab__hint">
                {GRAPH_TEMPLATE_OPTIONS.find((o) => o.id === templateId)?.hint}
              </p>
            </div>
            <div className="graph-tab__field">
              <label className="graph-tab__label" htmlFor="graph-params">
                Params (JSON object)
              </label>
              <textarea
                id="graph-params"
                className="graph-tab__textarea"
                rows={4}
                value={paramsJson}
                onChange={(e) => setParamsJson(e.target.value)}
                disabled={queryLoading}
                spellCheck={false}
              />
            </div>
            <button
              type="submit"
              className="graph-tab__submit"
              disabled={queryLoading}
            >
              {queryLoading ? "Running…" : "Run template"}
            </button>
            {queryError ? (
              <div className="graph-tab__queryError">
                <ApiErrorAlert
                  error={
                    queryError instanceof ApiRequestError
                      ? queryError
                      : queryError instanceof Error
                        ? queryError
                        : new Error(String(queryError))
                  }
                />
              </div>
            ) : null}
            {queryResult !== null ? (
              <div className="graph-tab__queryResult">
                <JsonCollapse data={queryResult} label="response" defaultOpen />
              </div>
            ) : null}
          </form>
        </section>
      ) : (
        <section className="graph-tab__section" aria-labelledby="graph-off">
          <h2 id="graph-off" className="graph-tab__h2">
            Explorer
          </h2>
          <p className="graph-tab__p graph-tab__muted">
            Set <code className="demo-shell__code">
              NEXT_PUBLIC_GRAPH_EXPLORER=true
            </code>{" "}
            in <code className="demo-shell__code">.env</code> to load stats and
            run server-defined template queries when the API is available.
          </p>
        </section>
      )}
    </article>
  );
}
