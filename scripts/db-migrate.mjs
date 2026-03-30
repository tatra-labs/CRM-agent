/**
 * Applies SQL files in `db/migrations/` in lexicographic order.
 * Usage: DATABASE_URL=... node scripts/db-migrate.mjs
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import pg from "pg";
import dotenv from "dotenv";

// Allow `npm run db:migrate` to work without manually exporting DATABASE_URL.
dotenv.config({ path: path.join(process.cwd(), ".env") });

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.join(__dirname, "..", "db", "migrations");

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL is required to run migrations.");
    process.exit(1);
  }

  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const files = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith(".sql"))
      .sort();
    if (files.length === 0) {
      console.log("No migrations found in", migrationsDir);
      return;
    }
    for (const file of files) {
      const full = path.join(migrationsDir, file);
      const sql = fs.readFileSync(full, "utf8");
      console.log("Applying migration:", file);
      await client.query(sql);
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
