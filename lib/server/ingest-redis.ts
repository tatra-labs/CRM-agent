import { Redis } from "@upstash/redis";

import { getUpstashRedisConfig, isUpstashRedisConfigured } from "@/lib/env";

/**
 * Optional Upstash Redis for ingest worker coordination (`plan/backend_plan.md` §10).
 * No chat caching or deduplication — ingest lease / global lock only.
 */

let client: Redis | null = null;

export function getOptionalRedis(): Redis | null {
  if (!isUpstashRedisConfigured()) return null;
  if (!client) {
    const { url, token } = getUpstashRedisConfig();
    client = new Redis({ url: url!, token: token! });
  }
  return client;
}

const leaseKey = (jobId: string) => `tatra:ingest:lease:${jobId}`;
const GLOBAL_WORKER_KEY = "tatra:ingest:worker:global";

/** Per-job lock while `processIngestJob` runs (multi-instance serverless). */
export async function tryAcquireIngestJobLease(
  redis: Redis,
  jobId: string,
  ttlSec: number,
): Promise<boolean> {
  const r = await redis.set(leaseKey(jobId), "1", { nx: true, ex: ttlSec });
  return r === "OK";
}

export async function releaseIngestJobLease(
  redis: Redis,
  jobId: string,
): Promise<void> {
  await redis.del(leaseKey(jobId));
}

/** Only one cron / `processNextQueuedJob` at a time across instances. */
export async function tryAcquireGlobalIngestWorkerLock(
  redis: Redis,
  ttlSec: number,
): Promise<boolean> {
  const r = await redis.set(GLOBAL_WORKER_KEY, "1", { nx: true, ex: ttlSec });
  return r === "OK";
}

export async function releaseGlobalIngestWorkerLock(redis: Redis): Promise<void> {
  await redis.del(GLOBAL_WORKER_KEY);
}
