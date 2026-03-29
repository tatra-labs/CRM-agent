# End-to-end tests (Phase 12)

## Run

```bash
npm run test:e2e:install   # once per machine: Chromium for Playwright
npm run test:e2e           # starts dev server if needed, runs `e2e/*.spec.ts`
```

Tests **mock** `GET /api/companies` and `GET /api/accounts` in the browser so the Database tab can be verified without a live Tatra API (`e2e/fixtures/mock-api.ts`).

Playwright starts Next.js on **port 3050** (see `playwright.config.ts`) so a separate `npm run dev` on **3000** does not block the suite.

**CI:** GitHub Actions runs the same tests (`.github/workflows/ci.yml`) with `CI=true` after lint, typecheck, and `next build`.

---

## Manual QA script

Align checks with **`doc/backend-design.md`** and API behavior.

1. **Health (optional)** → **Accounts** with API key → confirm rows load; use **pagination** (`meta.total`, Next/Previous) and optional state/rank filters.
2. **Ingest** CSV → poll job → if status reaches **`awaiting_review`**, submit **PATCH** review JSON → job **`complete`** (or **`failed`**).
3. **Agent 1** → **POST /api/ask** → response includes **`answer`**, **`evidence_summary`**, **`trace.trace_id`**; open **Observation** from the link.
4. **Agent 2** → **POST /api/chat** → **`assistant_message`**; note **`referent_id`** if present; **GET /api/chat/:session_id/history** matches UI timeline.
5. **Observation** → load **`GET /api/debug/traces/:trace_id`** (or embedded fallback); trace tree and export.
6. **Graph** → if **`NEXT_PUBLIC_GRAPH_EXPLORER`**, **`GET /api/graph/stats`** and template **`POST /api/graph/query`**.

Record regressions and API versions when filing issues.
