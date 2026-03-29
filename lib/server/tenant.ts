import { createHash } from "crypto";

import { getPool } from "@/lib/server/db";

/** Matches seed in `db/migrations/001_init.sql`. */
export const DEFAULT_SEED_TENANT_ID =
  "00000000-0000-4000-8000-000000000001";

function hashApiKey(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export type TenantResolution =
  | { ok: true; tenantId: string }
  | { ok: false; status: 401 | 503; message: string };

/**
 * Resolves tenant: Bearer → `api_keys.key_hash`, else assessment default
 * (`DEFAULT_TENANT_ID` or seed demo id).
 */
export async function resolveTenant(request: Request): Promise<TenantResolution> {
  const auth = request.headers.get("authorization");
  if (auth?.startsWith("Bearer ")) {
    const token = auth.slice(7).trim();
    if (token.length === 0) {
      return {
        ok: false,
        status: 401,
        message: "Empty Bearer token",
      };
    }
    const pool = getPool();
    if (!pool) {
      return {
        ok: false,
        status: 503,
        message: "DATABASE_URL is required for API key authentication",
      };
    }
    const keyHash = hashApiKey(token);
    const r = await pool.query<{ tenant_id: string }>(
      `SELECT tenant_id FROM api_keys WHERE key_hash = $1 LIMIT 1`,
      [keyHash],
    );
    if (!r.rows[0]) {
      return { ok: false, status: 401, message: "Invalid API key" };
    }
    return { ok: true, tenantId: r.rows[0].tenant_id };
  }

  const fromEnv = process.env.DEFAULT_TENANT_ID?.trim();
  if (fromEnv) return { ok: true, tenantId: fromEnv };

  return { ok: true, tenantId: DEFAULT_SEED_TENANT_ID };
}
