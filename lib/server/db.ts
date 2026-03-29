import { Pool, type PoolClient } from "pg";

import { getOptionalDatabaseUrl } from "@/lib/env";

let pool: Pool | null = null;

/** Returns null when DATABASE_URL is not set (demo UI can still run with empty data). */
export function getPool(): Pool | null {
  const url = getOptionalDatabaseUrl();
  if (!url) return null;
  if (!pool) {
    pool = new Pool({
      connectionString: url,
      max: 10,
    });
  }
  return pool;
}

export async function withClient<T>(
  fn: (client: PoolClient) => Promise<T>,
): Promise<T | null> {
  const p = getPool();
  if (!p) return null;
  const client = await p.connect();
  try {
    return await fn(client);
  } finally {
    client.release();
  }
}
