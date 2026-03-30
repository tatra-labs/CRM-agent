/**
 * **Destructive:** drops all objects in the `public` schema (all tables, indexes,
 * types, etc.) then reapplies migrations from `db/migrations/`.
 *
 * Does not touch Supabase-internal schemas (`auth`, `storage`, …) — only `public`.
 *
 * Safety: requires `DB_INIT_CONFIRM=true` in `.env` or the environment.
 *
 * Usage:
 *   DB_INIT_CONFIRM=true npm run db:init
 *   # or set DB_INIT_CONFIRM=true in .env temporarily
 */
import { spawnSync } from "node:child_process";
import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.join(__dirname, "..");

dotenv.config({
  path: path.join(projectRoot, ".env"),
  override: true,
});

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is required.");
  process.exit(1);
}

if (process.env.DB_INIT_CONFIRM !== "true") {
  console.error(
    "Refusing to reset the database without explicit confirmation.\n" +
      "This will DROP SCHEMA public CASCADE (all tables and data in `public`).\n" +
      "Set DB_INIT_CONFIRM=true in `.env` or your shell, then run again.",
  );
  process.exit(1);
}

async function main() {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    console.log("Dropping schema public CASCADE …");
    await client.query("DROP SCHEMA IF EXISTS public CASCADE;");
    console.log("Recreating schema public …");
    await client.query("CREATE SCHEMA public;");
    // Default privileges expected by Postgres / hosted providers (e.g. Supabase)
    await client.query("GRANT ALL ON SCHEMA public TO postgres;");
    await client.query("GRANT ALL ON SCHEMA public TO public;");
    console.log("Schema public is empty. Running migrations …");
  } finally {
    await client.end();
  }

  const r = spawnSync(
    process.execPath,
    [path.join(projectRoot, "scripts", "db-migrate.mjs")],
    {
      cwd: projectRoot,
      stdio: "inherit",
      env: { ...process.env, DATABASE_URL: url },
    },
  );
  if (r.status !== 0) {
    process.exit(r.status ?? 1);
  }
  console.log("Database initialized (public schema recreated + migrations applied).");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
