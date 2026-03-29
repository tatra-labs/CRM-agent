import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { jsonError } from "@/lib/server/errors";
import { listAccounts } from "@/lib/server/accounts-repository";
import { getPool } from "@/lib/server/db";
import { resolveTenant } from "@/lib/server/tenant";

import type { AccountsListResponse } from "@/lib/types/api";

export const runtime = "nodejs";

const uuidList = z.string().uuid();

function parseCommaUuids(raw: string | null): string[] | null {
  if (!raw?.trim()) return null;
  const parts = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const ids = parts.filter((p) => uuidList.safeParse(p).success);
  return ids.length > 0 ? ids : null;
}

function parseCommaSlugs(raw: string | null): string[] | null {
  if (!raw?.trim()) return null;
  const parts = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : null;
}

export async function GET(request: NextRequest) {
  const tenant = await resolveTenant(request);
  if (!tenant.ok) {
    return jsonError(
      tenant.status,
      tenant.status === 401 ? "UNAUTHORIZED" : "SERVICE_UNAVAILABLE",
      tenant.message,
    );
  }

  const pool = getPool();
  if (!pool) {
    const sp = request.nextUrl.searchParams;
    const limit = Math.min(
      Math.max(Number(sp.get("limit")) || 50, 1),
      500,
    );
    const offset = Math.max(Number(sp.get("offset")) || 0, 0);
    const body: AccountsListResponse = {
      data: [],
      meta: { total: 0, limit, offset },
    };
    return NextResponse.json(body);
  }

  const sp = request.nextUrl.searchParams;
  const limit = Math.min(
    Math.max(Number(sp.get("limit")) || 50, 1),
    500,
  );
  const offset = Math.max(Number(sp.get("offset")) || 0, 0);
  const state = sp.get("state") ?? undefined;
  const rank = sp.get("rank") ?? undefined;

  const companyIds = parseCommaUuids(sp.get("company_ids"));
  const legacySlugs = parseCommaSlugs(sp.get("companies"));
  const companyRaw = sp.get("company");
  const legacyCompany =
    companyRaw === "a" || companyRaw === "b" || companyRaw === "all"
      ? companyRaw
      : undefined;

  const client = await pool.connect();
  try {
    const { rows, total } = await listAccounts(client, {
      tenantId: tenant.tenantId,
      companyIds,
      legacyCompany,
      legacySlugs,
      limit,
      offset,
      state,
      rank,
    });

    const body: AccountsListResponse = {
      data: rows,
      meta: { total, limit, offset },
    };
    return NextResponse.json(body);
  } finally {
    client.release();
  }
}
