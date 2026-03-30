/**
 * Applies SQL files in `db/migrations/` in lexicographic order, tracking applied
 * files in `schema_migrations` so re-runs are safe.
 *
 * If the database already had schema from before this tracking existed, we
 * **baseline** (record migrations as applied without running) when we detect
 * existing tables/columns so `001_init.sql` does not fail with "already exists".
 *
 * Usage: npm run db:migrate
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import pg from "pg";
import dotenv from "dotenv";

dotenv.config({ path: path.join(process.cwd(), ".env") });

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.join(__dirname, "..", "db", "migrations");

async function tableExists(client, name) {
  const r = await client.query(
    `
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = $1
    `,
    [name],
  );
  return r.rows.length > 0;
}

async function columnExists(client, tableName, columnName) {
  const r = await client.query(
    `
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = $1
      AND column_name = $2
    `,
    [tableName, columnName],
  );
  return r.rows.length > 0;
}

async function ensureMigrationsTable(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
}

/**
 * One-time: if `schema_migrations` is empty but tables already exist, insert
 * rows so we skip re-applying DDL that would error.
 */
async function maybeBaselineExistingSchema(client, files) {
  const count = await client.query(
    `SELECT COUNT(*)::int AS c FROM schema_migrations`,
  );
  if (count.rows[0].c > 0) return;

  const hasCompanies = await tableExists(client, "companies");
  const hasIngestJobs = await tableExists(client, "ingest_jobs");
  const hasIngestFieldMappings = await tableExists(
    client,
    "ingest_field_mappings",
  );
  const hasRetryColumns =
    hasIngestJobs &&
    (await columnExists(client, "ingest_jobs", "next_retry_at"));
  const hasIngestContentSha =
    hasIngestJobs &&
    (await columnExists(client, "ingest_jobs", "content_sha256"));
  const hasIngestCanonicalFp =
    hasIngestJobs &&
    (await columnExists(client, "ingest_jobs", "canonical_fingerprint"));
  const hasAccountsTatraFp =
    (await tableExists(client, "accounts")) &&
    (await columnExists(client, "accounts", "tatra_row_fingerprint"));

  const toMark = [];
  if (hasCompanies) toMark.push("001_init.sql");
  if (hasIngestJobs) toMark.push("002_ingest_jobs.sql");
  if (hasIngestFieldMappings) toMark.push("003_postgres_metadata.sql");
  if (hasRetryColumns) toMark.push("004_ingest_worker_reliability.sql");
  if (hasIngestContentSha) toMark.push("005_ingest_content_dedup.sql");
  if (hasIngestCanonicalFp) toMark.push("006_ingest_canonical_dedup.sql");
  if (hasAccountsTatraFp) toMark.push("007_accounts_tatra_row_fingerprint.sql");

  if (toMark.length === 0) return;

  const known = new Set(files);
  const filtered = toMark.filter((f) => known.has(f));
  if (filtered.length === 0) return;

  console.log(
    "Existing schema detected — recording as applied (baseline):",
    filtered.join(", "),
  );
  for (const filename of filtered) {
    await client.query(
      `INSERT INTO schema_migrations (filename) VALUES ($1) ON CONFLICT (filename) DO NOTHING`,
      [filename],
    );
  }
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL is required to run migrations.");
    process.exit(1);
  }

  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  if (files.length === 0) {
    console.log("No migrations found in", migrationsDir);
    return;
  }

  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await ensureMigrationsTable(client);
    await maybeBaselineExistingSchema(client, files);

    for (const file of files) {
      const applied = await client.query(
        `SELECT 1 FROM schema_migrations WHERE filename = $1`,
        [file],
      );
      if (applied.rows.length > 0) {
        console.log("Skip (already applied):", file);
        continue;
      }

      const full = path.join(migrationsDir, file);
      const sql = fs.readFileSync(full, "utf8");
      console.log("Applying migration:", file);
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query(
          `INSERT INTO schema_migrations (filename) VALUES ($1)`,
          [file],
        );
        await client.query("COMMIT");
      } catch (e) {
        await client.query("ROLLBACK");
        throw e;
      }
    }
    console.log("Migrations finished.");
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
