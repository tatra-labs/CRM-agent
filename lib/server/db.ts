import path from "node:path";
import dotenv from "dotenv";
import { Pool, type PoolClient } from "pg";

import { getOptionalDatabaseUrl } from "@/lib/env";

let pool: Pool | null = null;
let poolUrl: string | null = null;

function reloadDotEnvForDev() {
  // Next.js loads .env at startup, but during local development it's easy to
  // tweak credentials and expect the running process to follow.
  // Reloading here keeps API routes consistent with scripts like `db:migrate`.
  if (process.env.NODE_ENV === "production") return;

  const envPath = path.join(process.cwd(), ".env");
  const result = dotenv.config({ path: envPath, override: true });
  // If `.env` doesn't exist, just keep going with whatever env vars Next
  // already provided.
  if (result?.error) return;
}

/** Returns null when DATABASE_URL is not set (demo UI can still run with empty data). */
export function getPool(): Pool | null {
  reloadDotEnvForDev();
  const url = getOptionalDatabaseUrl();
  if (!url) return null;

  // In dev, `.env` can change without a full process restart. If the pool
  // was created with an old DATABASE_URL, it will keep using stale creds.
  if (!pool || poolUrl !== url) {
    poolUrl = url;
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
