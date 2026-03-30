/**
 * Deployment checks for ingestion (Phase 8) — used by internal readiness route.
 */
import { mkdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { getIngestStorageConfig, getOptionalDatabaseUrl, isNeo4jConfigured } from "@/lib/env";

export type IngestReadinessResult = {
  ok: boolean;
  database_configured: boolean;
  database_reachable: boolean;
  neo4j_configured: boolean;
  ingest_storage_backend: "local" | "supabase";
  /** Local ingest temp dir writable (only meaningful for local backend). */
  local_ingest_dir_ok: boolean | null;
  cron_secret_configured: boolean;
};

export async function checkIngestReadiness(options: {
  pingDatabase: () => Promise<boolean>;
}): Promise<IngestReadinessResult> {
  const databaseConfigured = Boolean(getOptionalDatabaseUrl());
  const databaseReachable = databaseConfigured
    ? await options.pingDatabase()
    : false;

  const cfg = getIngestStorageConfig();
  let localIngestDirOk: boolean | null = null;
  if (cfg.backend === "local") {
    const dir = path.join(os.tmpdir(), "tatra-ingest");
    try {
      await mkdir(dir, { recursive: true });
      localIngestDirOk = true;
    } catch {
      localIngestDirOk = false;
    }
  }

  const cronSecretConfigured = Boolean(process.env.CRON_SECRET?.trim());

  const ok =
    databaseReachable &&
    (cfg.backend === "supabase" || localIngestDirOk === true) &&
    cronSecretConfigured;

  return {
    ok,
    database_configured: databaseConfigured,
    database_reachable: databaseReachable,
    neo4j_configured: isNeo4jConfigured(),
    ingest_storage_backend: cfg.backend,
    local_ingest_dir_ok: localIngestDirOk,
    cron_secret_configured: cronSecretConfigured,
  };
}
