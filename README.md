# Tatra assessment

Next.js app (App Router): UI and `/api/*` route handlers in one deploy. See **`doc/problem.md`** for requirements and **`doc/plan.md`** for delivery order.

## Prerequisites

- **Node.js 20+** (LTS recommended)
- npm (bundled with Node)

## Setup

1. Clone the repo and install dependencies:

   ```bash
   npm install
   ```

2. Copy environment template and fill in values (never commit `.env`):

   ```bash
   cp .env.example .env
   ```

   Variables are documented in **`.env.example`**. Server-only secrets must not be prefixed with `NEXT_PUBLIC_`.

### Company scope (assessment UI)

The shell loads **`GET /api/companies`** and lets you choose **which logical companies** (stable **uuid** + **name**) are **accessible** to agents — including **none** — in a **toggleable right sidebar** (header button; open/closed is remembered in the browser). That scope is sent as **`session_company_scope`** (uuid array) on ask/chat and appears on traces / Observation. Each **ingest** requires **`company_name` + CSV file**; new companies **enlarge** the list. An **Agent 2** chat session **locks** the scope until the session ends (`doc/backend-design.md` §2.5). The browser does **not** send a Bearer token; tenant is resolved **server-side**.

## Run locally

| Command | Purpose |
|--------|---------|
| `npm run dev` | Dev server with Turbopack (default: [http://localhost:3000](http://localhost:3000)) |
| `npm run build` | Production build |
| `npm run start` | Serve the production build (run `build` first) |
| `npm run lint` | ESLint (`next lint`) |
| `npm run typecheck` | TypeScript check (`tsc --noEmit`) |

The root path **`/`** and **`/demo`** redirect to **`/demo/database`**. Main tab routes are **`/demo/database`**, **`/demo/ingestion`**, **`/demo/agent-1`**, **`/demo/agent-2`**, **`/demo/architecture`**, **`/demo/graph`**, **`/demo/observation`**; **`/demo/docs`** lists repository documentation paths (see **`plan/frontend_plan.md`** Phase 1.3). API errors in the shell (e.g. failed **`GET /api/companies`**) show a **toast** as well as inline messaging.

## Documentation map

| Doc | Contents |
|-----|----------|
| `doc/backend-design.md` | HTTP API catalog and contracts |
| `doc/frontend-design.md` | UI / tabs / transparency |
| `doc/agent-design.md` | LangGraph, agents, memory |
| `doc/design.md` | Data model, Neo4j, normalization |
| `plan/frontend_plan.md` | Frontend phases and API client usage |

## Keeping this README in sync

When you change how the app is run or deployed, update this file in the same change:

- New or renamed **`package.json` scripts**
- New **required env vars** (mirror in `.env.example` and mention here)
- **Default ports**, base URLs, or preview URLs
- **Prerequisites** (Node version, package manager)

Optional: note major phase completions (e.g. “API routes live”) in one line so newcomers know what is implemented.
