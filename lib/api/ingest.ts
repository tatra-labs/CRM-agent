import { z } from "zod";

import { ApiRequestError, getApiBase } from "@/lib/api/client";
import { apiRoutes } from "@/lib/api/routes";
import {
  apiErrorBodySchema,
  ingestJobAcceptResponseSchema,
  ingestJobStatusSchema,
  ingestListResponseSchema,
  type ApiErrorBody,
  type IngestJobAcceptResponse,
  type IngestReviewBody,
} from "@/lib/types/api";

function buildUrl(path: string): string {
  const base = getApiBase();
  const normalized = path.startsWith("/") ? path : `/${path}`;
  if (!base) return normalized;
  return `${base}${normalized}`;
}

async function parseApiError(res: Response): Promise<ApiRequestError> {
  const contentType = res.headers.get("content-type") ?? "";
  const isJson = contentType.includes("application/json");
  let parsed: ApiErrorBody["error"] | null = null;
  if (isJson) {
    try {
      const raw: unknown = await res.json();
      const safe = apiErrorBodySchema.safeParse(raw);
      if (safe.success) parsed = safe.data.error;
    } catch {
      /* ignore non-JSON body */
    }
  }
  const msg =
    parsed?.message ??
    `Request failed: ${res.status} ${res.statusText}`;
  return new ApiRequestError(res.status, parsed, msg);
}

export async function fetchIngestList() {
  const res = await fetch(buildUrl(apiRoutes.ingest), {
    headers: { Accept: "application/json" },
  });
  if (!res.ok) throw await parseApiError(res);
  const data: unknown = await res.json();
  const parsed = ingestListResponseSchema.safeParse(data);
  if (!parsed.success) {
    throw new ApiRequestError(
      res.status,
      null,
      `Invalid response shape: ${parsed.error.message}`,
    );
  }
  return parsed.data;
}

export async function fetchIngestStatus(jobId: string) {
  const res = await fetch(buildUrl(apiRoutes.ingestStatus(jobId)), {
    headers: { Accept: "application/json" },
  });
  if (!res.ok) throw await parseApiError(res);
  const data: unknown = await res.json();
  const parsed = ingestJobStatusSchema.safeParse(data);
  if (!parsed.success) {
    throw new ApiRequestError(
      res.status,
      null,
      `Invalid response shape: ${parsed.error.message}`,
    );
  }
  return parsed.data;
}

/**
 * `multipart/form-data` with `file` + `company_name` — **202** accepted
 * (`doc/backend-design.md` §4.3).
 */
export async function postIngestMultipart(
  file: File,
  companyName: string,
): Promise<IngestJobAcceptResponse> {
  const form = new FormData();
  form.append("file", file);
  form.append("company_name", companyName.trim());

  const res = await fetch(buildUrl(apiRoutes.ingest), {
    method: "POST",
    body: form,
    headers: { Accept: "application/json" },
  });

  const contentType = res.headers.get("content-type") ?? "";
  const isJson = contentType.includes("application/json");

  if (!res.ok) {
    throw await parseApiError(res);
  }

  if (!isJson) {
    throw new ApiRequestError(
      res.status,
      null,
      "Expected JSON response",
    );
  }

  const data: unknown = await res.json();
  const parsed = ingestJobAcceptResponseSchema.safeParse(data);
  if (!parsed.success) {
    throw new ApiRequestError(
      res.status,
      null,
      `Invalid response shape: ${parsed.error.message}`,
    );
  }
  return parsed.data;
}

const patchReviewResponseSchema = z.record(z.string(), z.unknown()).optional();

export async function patchIngestReview(
  jobId: string,
  body: IngestReviewBody,
): Promise<Record<string, unknown> | null> {
  const res = await fetch(buildUrl(apiRoutes.ingestReview(jobId)), {
    method: "PATCH",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  if (res.status === 204 || res.status === 205) {
    return null;
  }

  const contentType = res.headers.get("content-type") ?? "";
  const isJson = contentType.includes("application/json");

  if (!res.ok) {
    throw await parseApiError(res);
  }

  if (!isJson) {
    return null;
  }

  const data: unknown = await res.json();
  const parsed = patchReviewResponseSchema.safeParse(data);
  if (!parsed.success) {
    throw new ApiRequestError(
      res.status,
      null,
      `Invalid response shape: ${parsed.error.message}`,
    );
  }
  return parsed.data ?? null;
}
