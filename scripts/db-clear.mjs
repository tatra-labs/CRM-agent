/**
 * Clears app data by truncating every `public` base table **except**
 * `schema_migrations`, so migration history is preserved. To drop the entire
 * `public` schema and re-run migrations, use `npm run db:init` with
 * `DB_INIT_CONFIRM=true` instead.
 *
 * Safety: requires `DB_CLEAR_CONFIRM=true` to run (in `.env` or your shell).
 *
 * Usage:
 *   npm run db:clear
 *   # or: DB_CLEAR_CONFIRM=true npm run db:clear
 */
import dotenv from "dotenv";
import path from "node:path";
import pg from "pg";

// Load `.env` first so `DATABASE_URL` and `DB_CLEAR_CONFIRM` apply.
// `override: true` lets `.env` win over stale shell values for this command.
dotenv.config({
  path: path.join(process.cwd(), ".env"),
  override: true,
});

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is required to clear the database.");
  process.exit(1);
}

if (process.env.DB_CLEAR_CONFIRM !== "true") {
  console.error(
    "Refusing to clear database without confirmation. " +
      "Set `DB_CLEAR_CONFIRM=true` in `.env` or in your shell for this command.",
  );
  process.exit(1);
}

async function main() {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const { rows } = await client.query(`
      select format('%I.%I', table_schema, table_name) as fqtn,
             table_name
      from information_schema.tables
      where table_schema = 'public'
        and table_type = 'BASE TABLE'
      order by table_schema, table_name;
    `);

    const tables = rows
      .filter((r) => r.table_name !== "schema_migrations")
      .map((r) => r.fqtn);
    if (tables.length === 0) {
      console.log(
        "No truncatable tables in public schema (only schema_migrations or empty). Nothing to clear.",
      );
      return;
    }

    // Note: we intentionally truncate only `public` tables (except `schema_migrations`).
    // This keeps Supabase internal schemas (auth/storage/etc.) intact.
    const sql = `
      TRUNCATE TABLE ${tables.join(", ")}
      RESTART IDENTITY
      CASCADE;
    `;

    console.log(
      `Truncating ${tables.length} public table(s) (skipping schema_migrations)…`,
    );
    await client.query(sql);
    console.log("Database cleared (public schema truncated).");
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

