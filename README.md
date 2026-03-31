# Tatra

Tatra is a Next.js (App Router) application that includes:
- CRM data exploration
- CSV ingestion + HITL review
- Two agent systems (stateless and stateful)
- Graph querying support
- Deep observation/trace replay for debugging

Core requirements: `doc/problem.md`
Implementation plans: `doc/plan.md`, `plan/agent_plan.md`, `plan/frontend_plan.md`
API contract reference: `doc/backend-design.md`

---

## Overall Implementation

### Architecture at a glance

- **Frontend**: Next.js + React (`/demo/*` tabbed UX)
- **Backend API**: same-origin route handlers under `app/api/*`
- **Primary DB**: Postgres (`DATABASE_URL`) for CRM tables, ingest jobs, sessions, and agent persistence
- **Graph DB**: Neo4j (`NEO4J_*`) for graph queries
- **LLM**: Anthropic (`ANTHROPIC_API_KEY`) for agent decisions and synthesis
- **Search**: Tavily (`TAVILY_API_KEY`) for internet_search tool
- **Optional ops/telemetry**: Upstash Redis + Langfuse

### Agent systems

- **Agent System 1 (Part 2, stateless)**
  Route: `/demo/agent-1`, API: `POST /api/ask`
  Flow: clarifier -> SQL/Cypher tools -> synthesis
  Persists agent session/turn/tool-calls for audit replay; request-scoped TCRC behavior.

- **Agent System 2 (Part 3, stateful)**
  Route: `/demo/agent-2`, API: `POST /api/chat` (and `POST /api/chat/stream`)
  Flow: supervisor loop + child agents + memory + referral + TCRC management
  Persists:
  - `agent_sessions`, `agent_turns`, `agent_messages`
  - `tool_calls`
  - `tool_result_cache_entries` / ops
  - `referral_cache_entries`
  - memory tables and observability events

### Observation implementation

Route: `/demo/observation`

Current capabilities:
- Filter by Agent System 1 / 2
- Left sidebar session/run navigation
- Trace metadata + raw trace tree
- Detailed trajectory timeline (chronological events)
- Per-event semantic state-change badges and key-level diffs
- Export trace JSON

Trace APIs:
- `GET /api/debug/traces`
- `GET /api/debug/traces/[trace_id]`

These now read from persisted agent/session/tool/step tables (no longer placeholder-only).

---

## Run Locally

### Prerequisites

- Node.js 20+ (Node 22 LTS recommended)
- npm
- Running Postgres (required for core features)
- Optional but recommended for full behavior: Anthropic key, Neo4j, Tavily

### Setup

```bash
git clone https://github.com/tatra-labs/CRM-agent
cd CRM-agent
npm install
cp .env.example .env
```

Then fill `.env` (at minimum for agent features):
- `DATABASE_URL`
- `ANTHROPIC_API_KEY`
- `TAVILY_API_KEY`
- `NEO4J_URI`, `NEO4J_USERNAME`, `NEO4J_PASSWORD` (for graph)
- `AGENT_STATEFUL_CHAT=true` (or `AGENT_SYSTEM_2=true`) for Part 3 chat path

### Database bootstrap

```bash
npm run db:migrate
```

Optional helpers:
- `npm run db:init` (destructive reset + migration reapply)
- `npm run db:clear` (truncate data)
- `npm run db:dedup` (account dedup workflow)

### Start app

```bash
npm run dev
```

Open: [http://localhost:3000](http://localhost:3000)

### Quality checks

```bash
npm run lint
npm run typecheck
npm run test:ingest
npm run test:agents
npm run test:e2e
```

---

## Run as Deployed Version (Vercel)

### 1) Create/Link project

- Import this Git repo in Vercel as a Next.js project.
- Build command: default (`next build`)
- Output: default (`.next`)

### 2) Configure environment variables

Copy server-side keys from `.env.example` into Vercel Project Settings:
- `DATABASE_URL`
- `ANTHROPIC_API_KEY`
- `TAVILY_API_KEY`
- `NEO4J_*`
- `UPSTASH_*` (if using worker locks)
- `LANGFUSE_*` (if using Langfuse)
- `CRON_SECRET`
- feature flags (`AGENT_STATEFUL_CHAT`, `AGENT_SYSTEM_2`, etc.)

Set browser-safe vars as needed:
- `NEXT_PUBLIC_APP_URL` = deployed URL
- `NEXT_PUBLIC_API_BASE` (only if API is split to another host; default same-origin)
- `NEXT_PUBLIC_GRAPH_EXPLORER`

### 3) Apply DB migrations for target environment

Run migration workflow against the production DB before smoke tests:

```bash
npm run db:migrate
```

### 4) Deploy + verify

Smoke-test:
- `/demo/database`
- `/demo/ingestion`
- `/demo/agent-1`
- `/demo/agent-2`
- `/demo/observation`

Also verify cron endpoints in `vercel.json`:
- `/api/internal/jobs/ingest` (every 2 min)
- `/api/internal/jobs/ingest-cleanup` (hourly)

### 5) Recommended pre-push gate

```bash
npm run ci
```

---

## Key Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Start dev server |
| `npm run build` | Production build |
| `npm run start` | Serve built app |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript check |
| `npm run test:ingest` | Ingest unit/integration tests |
| `npm run test:agents` | Agent system tests |
| `npm run test:e2e` | Playwright E2E |
| `npm run db:migrate` | Apply DB migrations |

---

## Further Improvement Points

### Observability

- Add queryable filters in debug API: by date range, status, tool, agent name, error-only.
- Add server-side pagination/cursoring for large trace sets.
- Add step-level “time spent by phase/agent/tool” charts.
- Add redaction layer for sensitive tool payload fields before persistence/export.
- Add explicit prompt hash/version lineage table for reproducibility audits.

### Agent quality and safety

- Add deterministic replay mode with captured prompts + tool stubs.
- Add stricter policy validators on supervisor decisions before execution.
- Expand referral ranking with hybrid semantic scoring and confidence calibration.
- Add per-tool rate limits and backoff telemetry.

### Performance and scale

- Batch query reads in debug routes to reduce N+1 patterns.
- Add DB indexes for high-volume observation queries (trace_id extraction, turn/session scans).
- Add caching for trace list endpoint with short TTL.

### Product/UX

- Add timeline grouping toggles (by agent, by step, by tool).
- Add “diff only” mode and shareable deep links to specific event IDs.
- Add compact/verbose view presets for operators vs engineers.

### Delivery/operations

- Add CI stage for smoke-calling debug trace APIs against seeded fixtures.
- Add migration compatibility checks for preview/prod drift.
- Add SLO dashboards (latency/error rates per route and per agent system).

---

## Documentation Map

| Doc | Purpose |
|---|---|
| `doc/backend-design.md` | API contracts + route behavior |
| `doc/frontend-design.md` | Tab architecture + UX patterns |
| `doc/agent-design.md` | Agent design reference |
| `doc/env-setup-tutorial.md` | Environment variable tutorial + sample setups |
| `plan/agent_plan.md` | Agent implementation phases/status |
| `plan/frontend_plan.md` | Frontend implementation phases/status |
| `e2e/README.md` | E2E strategy and manual QA checklist |

---

## Notes

- Never commit `.env`.
- Never expose secrets through `NEXT_PUBLIC_*`.
- Keep this README, `.env.example`, and `package.json` scripts in sync when behavior changes.
