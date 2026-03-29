import { z } from "zod";

import { SESSION_STORAGE_KEYS } from "./session-keys";

import type { ApiErrorBody } from "@/lib/types/api";
import {
  apiErrorBodySchema,
  getTraceIdFromEnvelope,
  traceEnvelopeSchema,
} from "@/lib/types/api";

/** Same-origin in browser; override with `NEXT_PUBLIC_API_BASE` if API is on another host. */
export function getApiBase(): string {
  const base =
    typeof process !== "undefined"
      ? process.env.NEXT_PUBLIC_API_BASE ?? ""
      : "";
  return base.replace(/\/$/, "");
}

/**
 * Read Bearer token from sessionStorage (client-only).
 * Returns null during SSR or when unset.
 */
export function getStoredApiKey(): string | null {
  if (typeof window === "undefined") return null;
  return sessionStorage.getItem(SESSION_STORAGE_KEYS.apiKey);
}

export function setStoredApiKey(token: string | null): void {
  if (typeof window === "undefined") return;
  if (token === null || token === "") {
    sessionStorage.removeItem(SESSION_STORAGE_KEYS.apiKey);
    return;
  }
  sessionStorage.setItem(SESSION_STORAGE_KEYS.apiKey, token);
}

export class ApiRequestError extends Error {
  constructor(
    public readonly status: number,
    public readonly body: ApiErrorBody["error"] | null,
    message: string,
  ) {
    super(message);
    this.name = "ApiRequestError";
  }

  get isUnauthorized(): boolean {
    return this.status === 401;
  }
}

function buildUrl(path: string): string {
  const base = getApiBase();
  const normalized = path.startsWith("/") ? path : `/${path}`;
  if (!base) return normalized;
  return `${base}${normalized}`;
}

export type ApiFetchOptions<T> = RequestInit & {
  /** Skip Authorization header (e.g. GET /api/health). */
  skipAuth?: boolean;
  /** Validate JSON body with Zod; throws on mismatch. */
  schema?: z.ZodType<T>;
  /** When set, return `null` on 204 or empty body instead of parsing JSON. */
  allowEmpty?: boolean;
};

/**
 * Typed fetch for Tatra API routes. Injects `Authorization: Bearer` from sessionStorage
 * unless `skipAuth` is true.
 */
export async function apiFetch<T>(
  path: string,
  options: ApiFetchOptions<T> = {},
): Promise<T | null> {
  const {
    skipAuth,
    schema,
    allowEmpty,
    headers: initHeaders,
    ...rest
  } = options;

  const headers = new Headers(initHeaders);
  if (!headers.has("Accept")) {
    headers.set("Accept", "application/json");
  }

  if (!skipAuth) {
    const key = getStoredApiKey();
    if (key) {
      headers.set("Authorization", `Bearer ${key}`);
    }
  }

  const res = await fetch(buildUrl(path), {
    ...rest,
    headers,
  });

  if (res.status === 204 || res.status === 205) {
    if (allowEmpty) return null;
    throw new ApiRequestError(res.status, null, "Empty response");
  }

  const contentType = res.headers.get("content-type") ?? "";
  const isJson = contentType.includes("application/json");

  if (!res.ok) {
    let parsed: ApiErrorBody["error"] | null = null;
    if (isJson) {
      try {
        const raw: unknown = await res.json();
        const safe = apiErrorBodySchema.safeParse(raw);
        if (safe.success) {
          parsed = safe.data.error;
        }
      } catch {
        /* ignore */
      }
    }
    const msg =
      parsed?.message ??
      `Request failed: ${res.status} ${res.statusText}`;
    throw new ApiRequestError(res.status, parsed, msg);
  }

  if (!isJson) {
    if (allowEmpty) return null;
    throw new ApiRequestError(
      res.status,
      null,
      "Expected JSON response",
    );
  }

  const data: unknown = await res.json();

  if (schema) {
    const parsed = schema.safeParse(data);
    if (!parsed.success) {
      console.error("[apiFetch] Schema mismatch", parsed.error.flatten());
      throw new ApiRequestError(
        res.status,
        null,
        `Invalid response shape: ${parsed.error.message}`,
      );
    }
    return parsed.data;
  }

  return data as T;
}

/** Re-export for Observation deep links. */
export { getTraceIdFromEnvelope };

export function getTraceIdFromUnknown(trace: unknown): string | undefined {
  if (!trace || typeof trace !== "object") return undefined;
  const t = traceEnvelopeSchema.safeParse(trace);
  if (!t.success) return undefined;
  return getTraceIdFromEnvelope(t.data);
}
