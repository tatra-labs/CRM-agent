import type { PoolClient } from "pg";

import type { CompanyId } from "@/lib/types/api";

/**
 * Persists frozen `session_company_scope` for Agent 2 (`doc/backend-design.md` §2.5).
 * Used when `POST /api/chat` is wired; table created in `003_postgres_metadata.sql`.
 */
export async function upsertChatSessionScope(
  client: PoolClient,
  sessionId: string,
  scope: CompanyId[],
): Promise<void> {
  await client.query(
    `
    INSERT INTO chat_sessions (session_id, session_company_scope, updated_at)
    VALUES ($1, $2::jsonb, now())
    ON CONFLICT (session_id) DO UPDATE SET
      session_company_scope = EXCLUDED.session_company_scope,
      updated_at = now()
    `,
    [sessionId, JSON.stringify(scope)],
  );
}

export async function getChatSessionScope(
  client: PoolClient,
  sessionId: string,
): Promise<CompanyId[] | null> {
  const r = await client.query<{ session_company_scope: unknown }>(
    `SELECT session_company_scope FROM chat_sessions WHERE session_id = $1`,
    [sessionId],
  );
  const row = r.rows[0];
  if (!row) return null;
  const raw = row.session_company_scope;
  if (!Array.isArray(raw)) return [];
  return raw.filter((x): x is CompanyId => typeof x === "string");
}
