import type { PoolClient } from "pg";

import type { CompanyId } from "@/lib/types/api";

/**
 * Persists frozen `session_company_scope` for Agent 2 (`doc/backend-design.md` §2.5).
 * Table: `003_postgres_metadata.sql` — scope is immutable after first insert.
 */
export async function insertChatSession(
  client: PoolClient,
  sessionId: string,
  scope: CompanyId[],
): Promise<"inserted" | "already_exists"> {
  try {
    await client.query(
      `
      INSERT INTO chat_sessions (session_id, session_company_scope, updated_at)
      VALUES ($1, $2::jsonb, now())
      `,
      [sessionId, JSON.stringify(scope)],
    );
    return "inserted";
  } catch (e: unknown) {
    const code = (e as { code?: string })?.code;
    if (code === "23505") return "already_exists";
    throw e;
  }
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
