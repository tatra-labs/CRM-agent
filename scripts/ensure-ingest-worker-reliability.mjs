/**
 * Applies `004_ingest_worker_reliability.sql` only when `ingest_jobs.next_retry_at`
 * is missing. Use this when the DB was created before Phase 5 and full `db:migrate`
 * cannot re-run `001_*` (tables already exist).
 *
 * Usage: npm run db:ensure-ingest-reliability
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import pg from "pg";
import dotenv from "dotenv";

dotenv.config({ path: path.join(process.cwd(), ".env") });

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationPath = path.join(
  __dirname,
  "..",
  "db",
  "migrations",
  "004_ingest_worker_reliability.sql",
);

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL is required.");
    process.exit(1);
  }

  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const check = await client.query(
      `
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'ingest_jobs'
        AND column_name = 'next_retry_at'
      `,
    );
    if (check.rows.length > 0) {
      console.log(
        "ingest_jobs.next_retry_at already exists — migration 004 already applied.",
      );
      return;
    }

    const sql = fs.readFileSync(migrationPath, "utf8");
    console.log("Applying db/migrations/004_ingest_worker_reliability.sql …");
    await client.query(sql);
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `);
    await client.query(
      `
      INSERT INTO schema_migrations (filename)
      VALUES ('004_ingest_worker_reliability.sql')
      ON CONFLICT (filename) DO NOTHING
      `,
    );
    console.log("Done. Retry your ingest request.");
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
