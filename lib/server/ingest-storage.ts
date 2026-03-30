import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  getIngestStorageConfig,
  getSupabaseConfig,
} from "@/lib/env";

type PutStoredFileResult = {
  storagePath: string;
  backend: "supabase" | "local";
  bytes: number;
};

type ParsedStoragePath =
  | { backend: "supabase"; bucket: string; objectPath: string }
  | { backend: "local"; filePath: string };

function parseStoragePath(storagePath: string): ParsedStoragePath {
  if (storagePath.startsWith("supabase://")) {
    const withoutScheme = storagePath.slice("supabase://".length);
    const firstSlash = withoutScheme.indexOf("/");
    if (firstSlash <= 0 || firstSlash >= withoutScheme.length - 1) {
      throw new Error("Invalid Supabase storage_path format");
    }
    return {
      backend: "supabase",
      bucket: withoutScheme.slice(0, firstSlash),
      objectPath: withoutScheme.slice(firstSlash + 1),
    };
  }
  if (storagePath.startsWith("file://")) {
    const filePath = storagePath.slice("file://".length);
    if (!filePath) throw new Error("Invalid local storage_path format");
    return { backend: "local", filePath };
  }
  throw new Error("Unknown storage_path scheme");
}

async function putToSupabase(
  bucket: string,
  objectPath: string,
  content: Buffer,
): Promise<string> {
  const supabase = getSupabaseConfig();
  if (!supabase.url || !supabase.serviceRoleKey) {
    throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required");
  }

  const base = supabase.url.replace(/\/+$/, "");
  const encodedPath = objectPath
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  const url = `${base}/storage/v1/object/${encodeURIComponent(bucket)}/${encodedPath}`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      apikey: supabase.serviceRoleKey,
      Authorization: `Bearer ${supabase.serviceRoleKey}`,
      "x-upsert": "true",
      "content-type": "text/csv; charset=utf-8",
    },
    body: new Uint8Array(content),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`Supabase upload failed (${response.status}): ${body}`);
  }

  return `supabase://${bucket}/${objectPath}`;
}

async function putToLocal(jobId: string, content: Buffer): Promise<string> {
  const dir = path.join(os.tmpdir(), "tatra-ingest");
  await mkdir(dir, { recursive: true });
  const filePath = path.join(dir, `${jobId}.csv`);
  await writeFile(filePath, content);
  return `file://${filePath}`;
}

export async function putIngestFile(
  jobId: string,
  filename: string,
  content: Buffer,
): Promise<PutStoredFileResult> {
  const cfg = getIngestStorageConfig();
  if (cfg.backend === "supabase") {
    const safeFilename = filename.replace(/[^\w.\-]+/g, "_");
    const objectPath = `${cfg.prefix}/${jobId}-${safeFilename}`;
    const storagePath = await putToSupabase(cfg.bucket, objectPath, content);
    return { storagePath, backend: "supabase", bytes: content.byteLength };
  }

  const storagePath = await putToLocal(jobId, content);
  return { storagePath, backend: "local", bytes: content.byteLength };
}

export async function readIngestFileText(storagePath: string): Promise<string> {
  const parsed = parseStoragePath(storagePath);
  if (parsed.backend === "local") {
    return readFile(parsed.filePath, "utf8");
  }

  const supabase = getSupabaseConfig();
  if (!supabase.url || !supabase.serviceRoleKey) {
    throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required");
  }
  const base = supabase.url.replace(/\/+$/, "");
  const encodedPath = parsed.objectPath
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  const url = `${base}/storage/v1/object/${encodeURIComponent(parsed.bucket)}/${encodedPath}`;

  const response = await fetch(url, {
    method: "GET",
    headers: {
      apikey: supabase.serviceRoleKey,
      Authorization: `Bearer ${supabase.serviceRoleKey}`,
    },
  });
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`Supabase read failed (${response.status}): ${body}`);
  }
  return response.text();
}

export async function deleteIngestFile(storagePath: string): Promise<void> {
  const parsed = parseStoragePath(storagePath);
  if (parsed.backend === "local") {
    await unlink(parsed.filePath);
    return;
  }

  const supabase = getSupabaseConfig();
  if (!supabase.url || !supabase.serviceRoleKey) {
    throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required");
  }
  const base = supabase.url.replace(/\/+$/, "");
  const removeUrl = `${base}/storage/v1/object/remove`;

  const response = await fetch(removeUrl, {
    method: "POST",
    headers: {
      apikey: supabase.serviceRoleKey,
      Authorization: `Bearer ${supabase.serviceRoleKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      bucketId: parsed.bucket,
      prefixes: [parsed.objectPath],
    }),
  });
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`Supabase delete failed (${response.status}): ${body}`);
  }
}

export function shouldDeleteIngestFileOnComplete(): boolean {
  return getIngestStorageConfig().deleteOnComplete;
}

export function storageMetadataForTable(
  backend: "supabase" | "local",
  bytes: number,
): Record<string, unknown> {
  return {
    storage_backend: backend,
    storage_bytes: bytes,
  };
}

