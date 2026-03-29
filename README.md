# Tatra assessment

Next.js (App Router) demo UI with same-origin **`/api/*`** route handlers: CRM normalization, ingest + HITL, two agents, graph, and Observation traces. Requirements live in **`doc/problem.md`**; delivery order in **`doc/plan.md`**.

**API contracts (authoritative for types and routes):** [`doc/backend-design.md`](doc/backend-design.md)

---

## Prerequisites

- **Node.js 20+** (22 LTS recommended for CI parity)
- **npm** (bundled with Node)

---

## Quick start

```bash
git clone https://github.com/tatra-labs/CRM-agent
cd CRM-agent
npm install
cp .env.example .env   # then edit .env — never commit it
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) — **`/`** and **`/demo`** redirect to **`/demo/database`**.

---

## Environment variables

| Variable | Exposed to browser? | Purpose |
|----------|---------------------|---------|
| **`NEXT_PUBLIC_API_BASE`** | Yes | Optional. Empty = same-origin `/api/*`. Use only for split API hosts. |
| **`NEXT_PUBLIC_GRAPH_EXPLORER`** | Yes | Set to `true` to enable the Graph tab explorer (stats + template query). |
| **`NEXT_PUBLIC_APP_URL`** | Yes | Public site URL (links, callbacks). |
| **`ANTHROPIC_API_KEY`**, **`DATABASE_URL`**, **`SUPABASE_*`**, **`NEO4J_*`**, **`UPSTASH_*`**, **`LANGFUSE_*`**, **`CRON_SECRET`**, etc. | **No** | Server / API routes only — set in Vercel **without** `NEXT_PUBLIC_`. |

**Rule:** Never put secrets or database credentials in **`NEXT_PUBLIC_*`** — those values are embedded in client bundles.

Full template with comments: **`.env.example`**.

---

## npm scripts

| Command | Purpose |
|---------|---------|
| `npm run dev` | Dev server (Turbopack), default port **3000** |
| `npm run build` | Production build (`next build`) |
| `npm run start` | Serve production build after `build` |
| `npm run lint` | ESLint (`next lint`) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run ci` | Lint + typecheck + production build |
| `npm run test:e2e` | Playwright E2E (starts Next on **3050**; see `playwright.config.ts`) |
| `npm run test:e2e:ui` | Playwright UI mode |
| `npm run test:e2e:install` | Install Playwright Chromium once |

---

## Documentation map

| Doc | Contents |
|-----|----------|
| [**`doc/backend-design.md`**](doc/backend-design.md) | HTTP API catalog, JSON shapes, status codes |
| **`doc/frontend-design.md`** | Tabs, routes, Observation UX |
| **`doc/agent-design.md`** | Agents, digests, LangGraph |
| **`doc/design.md`** | Data model, Neo4j, normalization |
| **`plan/frontend_plan.md`** | Frontend phases 0–13, checklist |

---

## Tab routes

| Route | Tab |
|-------|-----|
| `/demo/database` | Accounts table, CSV export |
| `/demo/ingestion` | CSV upload, job poll, HITL review |
| `/demo/agent-1` | Ask (Part 2) |
| `/demo/agent-2` | Chat (Part 3) |
| `/demo/architecture` | Static architecture recap |
| `/demo/graph` | Graph principles + optional explorer |
| `/demo/observation` | Trace tree, filters, export |
| `/demo/docs` | Index of repo doc paths |

The shell loads **`GET /api/companies`** and persists **accessible companies** (session scope for ask/chat and accounts). The browser does **not** send `Authorization` for assessment flows; optional **`TATRA_API_KEY`** and **`session_company_scope`** validation are **server-side** (`doc/backend-design.md` §2.1).

---

## Testing & QA

- **Automated:** `npm run test:e2e` — mocks `GET /api/companies` and `GET /api/accounts` in-browser. Details: **`e2e/README.md`**.
- **Manual:** Same file includes a **6-step** checklist aligned with the backend (accounts → ingest → agents → observation → graph).

---

## Deployment (Vercel)

1. **Import** the Git repository; framework **Next.js** (default `npm run build`, output `.next`).
2. **Environment variables:** add server keys from **`.env.example`** in the Vercel project dashboard. Mirror **Preview** vs **Production** as needed.
3. Set **`NEXT_PUBLIC_APP_URL`** to the deployed URL when you rely on absolute links.
4. Run **`npm run ci`** locally before pushing; CI runs lint, typecheck, build, and E2E (see **`.github/workflows/ci.yml`**).

---

## Implementation status

Phases **0–12** are implemented per **`plan/frontend_plan.md`** (types, tabs, Observation, polish, Playwright). **Phase 13** is this README + deploy notes + CI.

---

## Keeping this README in sync

Update this file when you change:

- **`package.json` scripts**
- **Required env vars** (keep **`.env.example`** in lockstep)
- **Ports**, base URLs, or deployment assumptions
- **Major feature completion** (one line in “Implementation status” is enough)

Optional: add **tab screenshots** under `public/` for onboarding and link them in the table above.
