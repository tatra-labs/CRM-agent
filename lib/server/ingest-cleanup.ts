import type { PoolClient } from "pg";

import { getIngestFileRetentionHours } from "@/lib/env";
import { deleteIngestFile } from "@/lib/server/ingest-storage";
import {
  clearIngestStoragePath,
  listStaleIngestFiles,
} from "@/lib/server/ingest-repository";

export type IngestCleanupResult = {
  scanned: number;
  deleted: number;
  failed: number;
  retention_hours: number;
  errors: Array<{ job_id: string; message: string }>;
};

export async function cleanupStaleIngestFiles(
  client: PoolClient,
  options?: { retentionHours?: number; limit?: number },
): Promise<IngestCleanupResult> {
  const retentionHours = options?.retentionHours ?? getIngestFileRetentionHours();
  const limit = options?.limit ?? 200;

  const staleJobs = await listStaleIngestFiles(client, retentionHours, limit);
  let deleted = 0;
  let failed = 0;
  const errors: Array<{ job_id: string; message: string }> = [];

  for (const job of staleJobs) {
    try {
      await deleteIngestFile(job.storage_path);
      await clearIngestStoragePath(client, job.id);
      deleted += 1;
    } catch (e) {
      failed += 1;
      errors.push({ job_id: job.id, message: String(e) });
    }
  }

  return {
    scanned: staleJobs.length,
    deleted,
    failed,
    retention_hours: retentionHours,
    errors,
  };
}

