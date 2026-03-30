/**
 * Dedup account rows in Postgres (relational) and align the Neo4j CRM subgraph.
 *
 * Relational: within each (company_id, match_key), keeps the newest row
 * (created_at DESC, id DESC) and deletes the rest. Rows with NULL/empty match_key
 * are left unchanged (no stable identity key).
 *
 * Graph: DETACH DELETE :Account nodes for removed row ids; drop orphan :AccountName
 * (no incoming IDENTIFIED_BY). Optional full reconcile removes any :Account whose
 * account_row_id no longer exists in Postgres.
 *
 * Safety:
 *   DB_DEDUP_CONFIRM=true        — required to mutate
 *   DB_DEDUP_DRY_RUN=true      — print plan only (no DELETE in PG or Neo4j)
 *   DB_DEDUP_RECONCILE_GRAPH=true — after dedup, delete :Account nodes missing from Postgres
 *
 * Also clears `duplicate_group_id` on any row whose group no longer has 2+ members (Postgres).
 *
 * Usage:
 *   DB_DEDUP_CONFIRM=true npm run db:dedup
 *   DB_DEDUP_CONFIRM=true DB_DEDUP_DRY_RUN=true npm run db:dedup
 */
import path from "node:path";

import dotenv from "dotenv";
import neo4j from "neo4j-driver";
import pg from "pg";

dotenv.config({
  path: path.join(process.cwd(), ".env"),
  override: true,
});

function optional(name) {
  const v = process.env[name];
  return v && v.length > 0 ? v : undefined;
}

const BATCH = 250;

/**
 * @param {import('pg').PoolClient} client
 * @returns {Promise<string[]>} UUIDs to remove (duplicates only)
 */
async function findDuplicateAccountIds(client) {
  const { rows } = await client.query(`
    SELECT id::text AS id
    FROM (
      SELECT
        id,
        ROW_NUMBER() OVER (
          PARTITION BY company_id, match_key
          ORDER BY created_at DESC, id DESC
        ) AS rn
      FROM accounts
      WHERE match_key IS NOT NULL AND btrim(match_key) <> ''
    ) t
    WHERE rn > 1
  `);
  return rows.map((r) => r.id);
}

/**
 * @param {import('pg').PoolClient} client
 * @returns {Promise<{ id: string; company_id: string; company_name: string; match_key: string }[]>}
 */
async function loadDupSummary(client) {
  const { rows } = await client.query(`
    SELECT a.id::text AS id, a.company_id::text AS company_id, c.name AS company_name, a.match_key
    FROM accounts a
    JOIN companies c ON c.id = a.company_id
    WHERE a.id IN (
      SELECT id
      FROM (
        SELECT
          id,
          ROW_NUMBER() OVER (
            PARTITION BY company_id, match_key
            ORDER BY created_at DESC, id DESC
          ) AS rn
        FROM accounts
        WHERE match_key IS NOT NULL AND btrim(match_key) <> ''
      ) x
      WHERE rn > 1
    )
    ORDER BY a.company_id, a.match_key, a.created_at
  `);
  return rows;
}

/**
 * @param {import('neo4j-driver').Driver} driver
 * @param {string} database
 * @param {string[]} accountRowIds
 */
async function neo4jDetachDeleteAccounts(driver, database, accountRowIds) {
  if (accountRowIds.length === 0) return { deleted: 0 };
  const session = driver.session({ database });
  let deleted = 0;
  try {
    for (let i = 0; i < accountRowIds.length; i += BATCH) {
      const batch = accountRowIds.slice(i, i + BATCH);
      const res = await session.executeWrite((tx) =>
        tx.run(
          `
          UNWIND $ids AS rid
          MATCH (a:Account {account_row_id: rid})
          DETACH DELETE a
          `,
          { ids: batch },
        ),
      );
      deleted += nodesDeleted(res.summary);
    }
  } finally {
    await session.close();
  }
  return { deleted };
}

function nodesDeleted(summary) {
  if (!summary || !summary.counters) return 0;
  try {
    const u = summary.counters.updates();
    if (u && typeof u.nodesDeleted === "number") return u.nodesDeleted;
    if (typeof summary.counters.nodesDeleted === "number")
      return summary.counters.nodesDeleted;
  } catch {
    /* ignore */
  }
  return 0;
}

/**
 * @param {import('neo4j-driver').Driver} driver
 * @param {string} database
 */
async function neo4jDeleteOrphanAccountNames(driver, database) {
  const session = driver.session({ database });
  try {
    const res = await session.executeWrite((tx) =>
      tx.run(
        `
        MATCH (n:AccountName)
        WHERE NOT EXISTS { MATCH (:Account)-[:IDENTIFIED_BY]->(n) }
        DETACH DELETE n
        `,
      ),
    );
    return { deleted: nodesDeleted(res.summary) };
  } finally {
    await session.close();
  }
}

/**
 * @param {import('neo4j-driver').Driver} driver
 * @param {string} database
 * @param {Set<string>} pgAccountIds
 */
async function neo4jReconcileStrayAccounts(driver, database, pgAccountIds) {
  const session = driver.session({ database });
  const toDelete = [];
  try {
    const res = await session.executeRead((tx) =>
      tx.run(`MATCH (a:Account) RETURN a.account_row_id AS id`),
    );
    for (const rec of res.records) {
      const id = rec.get("id");
      const sid = id == null ? "" : String(id);
      if (sid && !pgAccountIds.has(sid)) toDelete.push(sid);
    }
  } finally {
    await session.close();
  }

  if (toDelete.length === 0) return { scanned: 0, deleted: 0 };

  const r = await neo4jDetachDeleteAccounts(driver, database, toDelete);
  return { scanned: toDelete.length, deleted: r.deleted };
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL is required.");
    process.exit(1);
  }

  if (process.env.DB_DEDUP_CONFIRM !== "true") {
    console.error(
      "Refusing to run without DB_DEDUP_CONFIRM=true (destructive: deletes duplicate account rows).",
    );
    process.exit(1);
  }

  const dryRun = process.env.DB_DEDUP_DRY_RUN === "true";
  const reconcileGraph = process.env.DB_DEDUP_RECONCILE_GRAPH === "true";

  const neoUri = optional("NEO4J_URI");
  const neoUser = optional("NEO4J_USERNAME");
  const neoPass = optional("NEO4J_PASSWORD");
  const neoDb = optional("NEO4J_DATABASE") || "neo4j";
  const neoReady = Boolean(neoUri && neoUser && neoPass);

  const client = new pg.Client({ connectionString: url });
  await client.connect();

  let driver = null;
  if (neoReady) {
    driver = neo4j.driver(neoUri, neo4j.auth.basic(neoUser, neoPass));
  } else {
    console.warn(
      "[db:dedup] Neo4j env incomplete — graph steps will be skipped (set NEO4J_*).",
    );
  }

  try {
    const toRemove = await findDuplicateAccountIds(client);
    const summary = await loadDupSummary(client);

    console.log(
      `[db:dedup] Duplicate account rows (by company_id + match_key): ${toRemove.length}`,
    );
    if (summary.length > 0 && summary.length <= 30) {
      for (const s of summary) {
        console.log(
          `  - remove ${s.id} | ${s.company_name} | match_key=${s.match_key}`,
        );
      }
    } else if (summary.length > 30) {
      console.log(`  (listing suppressed; ${summary.length} rows — see counts above)`);
    }

    if (dryRun) {
      const { rows: cgRows } = await client.query(`
        SELECT count(*)::int AS c FROM accounts a
        WHERE a.duplicate_group_id IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM accounts b
            WHERE b.duplicate_group_id = a.duplicate_group_id
              AND b.id <> a.id
          )
      `);
      const orphanCg = cgRows[0]?.c ?? 0;
      console.log(
        `[db:dedup] Would clear orphan duplicate_group_id on ${orphanCg} row(s).`,
      );
      console.log("[db:dedup] DB_DEDUP_DRY_RUN=true — no data changed.");
      if (driver && toRemove.length > 0) {
        console.log(
          `[db:dedup] Would delete up to ${toRemove.length} :Account node(s) + run orphan :AccountName cleanup.`,
        );
      }
      if (driver && reconcileGraph) {
        const { rows: idRows } = await client.query(`SELECT id::text FROM accounts`);
        const alive = new Set(idRows.map((r) => r.id));
        const session = driver.session({ database: neoDb });
        try {
          const res = await session.executeRead((tx) =>
            tx.run(`MATCH (a:Account) RETURN a.account_row_id AS id`),
          );
          let stray = 0;
          for (const rec of res.records) {
            const id = rec.get("id");
            if (id != null && !alive.has(String(id))) stray += 1;
          }
          console.log(
            `[db:dedup] Would reconcile ~${stray} stray :Account node(s) vs Postgres.`,
          );
        } finally {
          await session.close();
        }
      } else if (reconcileGraph && !driver) {
        console.log(
          "[db:dedup] Graph reconcile requested but Neo4j is not configured.",
        );
      }
      return;
    }

    let deletedPg = 0;
    if (toRemove.length > 0) {
      const del = await client.query(
        `DELETE FROM accounts WHERE id = ANY($1::uuid[])`,
        [toRemove],
      );
      deletedPg = del.rowCount ?? 0;
      console.log(`[db:dedup] Postgres DELETE accounts: ${deletedPg}`);
    } else {
      console.log("[db:dedup] Postgres — no duplicate keys to remove.");
    }

    const loneGroups = await client.query(`
      UPDATE accounts a
      SET duplicate_group_id = NULL,
          updated_at = now()
      WHERE a.duplicate_group_id IS NOT NULL
        AND NOT EXISTS (
          SELECT 1
          FROM accounts b
          WHERE b.duplicate_group_id = a.duplicate_group_id
            AND b.id <> a.id
        )
    `);
    console.log(
      `[db:dedup] Postgres — cleared orphan duplicate_group_id on ${loneGroups.rowCount ?? 0} row(s).`,
    );

    if (!driver) return;

    console.log("[db:dedup] Neo4j — removing :Account nodes for deleted row ids…");
    const acc = await neo4jDetachDeleteAccounts(driver, neoDb, toRemove);
    console.log(`[db:dedup] Neo4j — detached deleted :Account (matched ops): ${acc.deleted}`);

    console.log("[db:dedup] Neo4j — removing orphan :AccountName nodes…");
    const orphan = await neo4jDeleteOrphanAccountNames(driver, neoDb);
    console.log(`[db:dedup] Neo4j — orphan :AccountName removed: ${orphan.deleted}`);

    if (reconcileGraph) {
      const { rows } = await client.query(`SELECT id::text FROM accounts`);
      const alive = new Set(rows.map((r) => r.id));
      console.log(
        "[db:dedup] Neo4j — reconciling stray :Account (not in Postgres)…",
      );
      const recRes = await neo4jReconcileStrayAccounts(driver, neoDb, alive);
      console.log(
        `[db:dedup] Neo4j — reconcile: removed ${recRes.deleted} stray :Account (candidates ${recRes.scanned}).`,
      );
    } else {
      console.log(
        "[db:dedup] Skipping full graph reconcile (set DB_DEDUP_RECONCILE_GRAPH=true to enable).",
      );
    }

    console.log("[db:dedup] Done.");
  } finally {
    await client.end();
    if (driver) await driver.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
