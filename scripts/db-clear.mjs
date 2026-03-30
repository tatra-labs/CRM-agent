/**
 * Clears app data by truncating all `public` schema tables.
 *
 * Safety: requires `DB_CLEAR_CONFIRM=true` to run.
 *
 * Usage:
 *   DB_CLEAR_CONFIRM=true npm run db:clear
 */
import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// IMPORTANT: destructive script guard.
// We capture confirmation *before* loading `.env` so that `DB_CLEAR_CONFIRM`
// in `.env` cannot accidentally enable the wipe.
const confirmFromShell = process.env.DB_CLEAR_CONFIRM;

// Load local `.env` so `DATABASE_URL` exists when running via npm scripts.
dotenv.config({
  path: path.join(process.cwd(), ".env"),
});

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is required to clear the database.");
  process.exit(1);
}

if (confirmFromShell !== "true") {
  console.error(
    "Refusing to clear database without confirmation from the running shell. " +
      'Set `DB_CLEAR_CONFIRM=true` in your shell for this command.',
  );
  process.exit(1);
}

async function main() {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const { rows } = await client.query(`
      select format('%I.%I', table_schema, table_name) as fqtn
      from information_schema.tables
      where table_schema = 'public'
        and table_type = 'BASE TABLE'
      order by table_schema, table_name;
    `);

    const tables = rows.map((r) => r.fqtn);
    if (tables.length === 0) {
      console.log("No tables found in public schema. Nothing to clear.");
      return;
    }

    // Note: we intentionally truncate only `public` tables.
    // This keeps Supabase internal schemas (auth/storage/etc.) intact.
    const sql = `
      TRUNCATE TABLE ${tables.join(", ")}
      RESTART IDENTITY
      CASCADE;
    `;

    console.log(`Truncating ${tables.length} public table(s)...`);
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

