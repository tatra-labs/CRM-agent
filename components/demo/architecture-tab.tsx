import Link from "next/link";

/**
 * Static recap for `/demo/architecture` — sourced from `doc/design.md` §1, §8
 * and `doc/agent-design.md` §2, §3, §8 (`plan/frontend_plan.md` Phase 8).
 */
export function ArchitectureTab() {
  return (
    <article className="architecture-tab">
      <header className="architecture-tab__header">
        <h1 className="architecture-tab__title">Architecture</h1>
        <p className="architecture-tab__lead">
          Verbal overview of the Tatra schema, agent graphs, memory tiers, and
          how SQL vs Cypher fit together. Authoritative detail lives in the repo
          markdown listed on{" "}
          <Link href="/demo/docs" className="architecture-tab__inlineLink">
            Documentation
          </Link>
          .
        </p>
      </header>

      <section className="architecture-tab__section" aria-labelledby="arch-tatra">
        <h2 id="arch-tatra" className="architecture-tab__h2">
          Tatra schema (logical)
        </h2>
        <p className="architecture-tab__p">
          Canonical field identifiers for APIs and agents. Physical columns stay
          flexible (e.g. <code className="demo-shell__code">rank</code> is{" "}
          <code className="demo-shell__code">text</code> — scales differ by
          tenant; see field metadata per ingest).
        </p>
        <div className="architecture-tab__tableWrap">
          <table className="architecture-tab__table">
            <thead>
              <tr>
                <th scope="col">Canonical field</th>
                <th scope="col">Role</th>
                <th scope="col">Storage</th>
                <th scope="col">Notes</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <code>account_name</code>
                </td>
                <td>Core identity</td>
                <td>text</td>
                <td>Normalized for matching; display may differ.</td>
              </tr>
              <tr>
                <td>
                  <code>owner</code>
                </td>
                <td>Rep</td>
                <td>text</td>
                <td />
              </tr>
              <tr>
                <td>
                  <code>rank</code>
                </td>
                <td>Tier / priority</td>
                <td>text + metadata</td>
                <td>Scale in ingest metadata, not one global enum.</td>
              </tr>
              <tr>
                <td>
                  <code>last_activity</code>
                </td>
                <td>Recency</td>
                <td>date or timestamptz</td>
                <td>Unified after parse.</td>
              </tr>
              <tr>
                <td>
                  <code>state</code>
                </td>
                <td>Geography</td>
                <td>text</td>
                <td>Prefer 2-letter when known.</td>
              </tr>
              <tr>
                <td>
                  <code>segment</code>
                </td>
                <td>Market</td>
                <td>text</td>
                <td />
              </tr>
              <tr>
                <td>
                  <code>category</code>
                </td>
                <td>Vertical</td>
                <td>text</td>
                <td />
              </tr>
              <tr>
                <td>
                  <code>territory</code>
                </td>
                <td>Region</td>
                <td>text</td>
                <td />
              </tr>
            </tbody>
          </table>
        </div>
        <p className="architecture-tab__p architecture-tab__p--muted">
          Optional canonical slot{" "}
          <code className="demo-shell__code">engagement_temperature</code> when
          the source exposes Hot/Warm/Cold alongside letter{" "}
          <code className="demo-shell__code">rank</code>. Columns not mapped to
          Tatra fields land in <code className="demo-shell__code">extensions</code>{" "}
          (JSONB) so nothing is dropped.
        </p>
      </section>

      <section className="architecture-tab__section" aria-labelledby="arch-memory">
        <h2 id="arch-memory" className="architecture-tab__h2">
          Memory tiers
        </h2>
        <div className="architecture-tab__cards">
          <div className="architecture-tab__card">
            <h3 className="architecture-tab__h3">Ephemeral</h3>
            <p className="architecture-tab__p">
              Single LangGraph invocation — scratch intent, referral deltas before
              checkpoint commit, retry counters.
            </p>
          </div>
          <div className="architecture-tab__card">
            <h3 className="architecture-tab__h3">Session</h3>
            <p className="architecture-tab__p">
              Same <code className="demo-shell__code">thread_id</code> /{" "}
              <code className="demo-shell__code">session_id</code> across HTTP
              requests: checkpoints (digest-only tool content in messages),{" "}
              <code className="demo-shell__code">referral_frame</code>, Neo4j
              mirrors for preferences and referents. Model sees last N digests +
              summaries — not full row dumps.
            </p>
          </div>
          <div className="architecture-tab__card">
            <h3 className="architecture-tab__h3">Long-term</h3>
            <p className="architecture-tab__p">
              Cross-session patterns, standing filters, corrections — graph-backed
              where designed; hydrated into{" "}
              <code className="demo-shell__code">hydrate_session</code> as short
              bullets for the supervisor.
            </p>
          </div>
        </div>
      </section>

      <section className="architecture-tab__section" aria-labelledby="arch-langgraph">
        <h2 id="arch-langgraph" className="architecture-tab__h2">
          LangGraph overview
        </h2>
        <p className="architecture-tab__p">
          Graphs are implemented with{" "}
          <strong>@langchain/langgraph</strong> on Node.js API routes; state uses
          reducers for messages, digests,{" "}
          <code className="demo-shell__code">ui_payload</code> (full rows to the
          client, not the next LLM), and (Part 3){" "}
          <code className="demo-shell__code">referral_frame</code>.
        </p>

        <h3 className="architecture-tab__h3">Part 2 — stateless analyst</h3>
        <p className="architecture-tab__p">
          Nodes: <strong>classify_intent</strong> →{" "}
          <strong>plan_tools</strong> → <strong>execute_tools</strong> →{" "}
          <strong>maybe_replan</strong> (retry or continue) →{" "}
          <strong>synthesize_answer</strong> → <strong>format_trace</strong>.
          Checkpointing not required across <code className="demo-shell__code">
            /api/ask
          </code>{" "}
          calls.
        </p>
        <pre className="architecture-tab__flow" aria-label="Part 2 control flow">
          {`START → classify_intent → plan_tools → execute_tools → maybe_replan
       ↑__________________________________| (retry)
       … → synthesize_answer → format_trace → END`}
        </pre>

        <h3 className="architecture-tab__h3">Part 3 — stateful chat</h3>
        <p className="architecture-tab__p">
          <code className="demo-shell__code">configurable.thread_id === session_id</code>{" "}
          with a checkpointer (MemorySaver in dev, Postgres in prod). Additional
          nodes include <strong>hydrate_session</strong>,{" "}
          <strong>supervisor</strong> (referral resolution),{" "}
          <strong>memory_write</strong>, optional <strong>research_web</strong>,{" "}
          <strong>synthesize_reply</strong>, <strong>summarize_turn</strong>, then{" "}
          <strong>format_trace</strong>.
        </p>
      </section>

      <section className="architecture-tab__section" aria-labelledby="arch-sql-cypher">
        <h2 id="arch-sql-cypher" className="architecture-tab__h2">
          SQL vs Cypher
        </h2>
        <p className="architecture-tab__p">
          The LLM does not emit arbitrary SQL or Cypher. Tools use structured
          parameters; builders enforce tenant + company scope and read-only access.
        </p>
        <div className="architecture-tab__tableWrap">
          <table className="architecture-tab__table">
            <thead>
              <tr>
                <th scope="col">Surface</th>
                <th scope="col">Store</th>
                <th scope="col">Primary use</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>SQL query agent</td>
                <td>Postgres</td>
                <td>
                  Filters, aggregates, leaderboards, referral-scoped IN lists —
                  authoritative tabular account facts.
                </td>
              </tr>
              <tr>
                <td>Cypher query agent</td>
                <td>Neo4j</td>
                <td>
                  Traversals (company → accounts → names), session/memory
                  subgraph, graph-native questions — not a second source of truth
                  for bulk export when Postgres already holds rows.
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="architecture-tab__p">
          <strong>Rule of thumb:</strong> tabular / aggregate answers → Postgres.
          Relationships and memory → Neo4j. When both apply, bias to SQL for
          analytics consistency.
        </p>
      </section>

      <section className="architecture-tab__section" aria-labelledby="arch-rules">
        <h2 id="arch-rules" className="architecture-tab__h2">
          Normalization rule IDs
        </h2>
        <p className="architecture-tab__p">
          Deterministic ingest transforms use stable IDs for logs, tests, and
          traces (<code className="demo-shell__code">rules_applied</code> per row).
        </p>
        <ul className="architecture-tab__ruleList">
          <li>
            <code>N-ACC-001</code> — trim leading/trailing whitespace on account
            names
          </li>
          <li>
            <code>N-ACC-002</code> — collapse internal whitespace to a single
            space
          </li>
          <li>
            <code>N-ACC-003</code> — match key lowercase for identity comparison
          </li>
          <li>
            <code>N-ACC-004</code> — match key strips punctuation for fuzzy bucket
          </li>
          <li>
            <code>N-OWN-001</code> — trim/collapse <code>owner</code>
          </li>
          <li>
            <code>N-OWN-002</code> — optional title-case owner (policy)
          </li>
          <li>
            <code>N-GEO-001</code> — sentinel “no state” → NULL
          </li>
          <li>
            <code>N-GEO-002</code> — normalize to 2-letter USPS when possible
          </li>
          <li>
            <code>N-DATE-001</code> — parse known date patterns only
          </li>
          <li>
            <code>N-RANK-001</code> — strip numeric rating prefixes (e.g.{" "}
            <code>1 - Hot</code>)
          </li>
          <li>
            <code>N-RANK-002</code> — persist scale in metadata, not a global DB
            enum
          </li>
          <li>
            <code>N-EXT-001</code> — preserve lossless copy in{" "}
            <code>extensions</code>
          </li>
        </ul>
      </section>

      <footer className="architecture-tab__footer">
        <p className="architecture-tab__p">
          Full prose and diagrams:{" "}
          <code className="demo-shell__code">doc/design.md</code>,{" "}
          <code className="demo-shell__code">doc/agent-design.md</code>. Open in
          your editor or host; see{" "}
          <Link href="/demo/docs" className="architecture-tab__inlineLink">
            /demo/docs
          </Link>{" "}
          for paths.
        </p>
      </footer>
    </article>
  );
}
