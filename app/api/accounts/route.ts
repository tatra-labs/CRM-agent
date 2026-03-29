import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { listAccounts } from "@/lib/server/accounts-repository";
import { resolveAuth } from "@/lib/server/auth";
import { jsonError } from "@/lib/server/errors";
import { getPool } from "@/lib/server/db";
import { resolveAccountsCompanyIdsFilter } from "@/lib/server/session-scope";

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
  const auth = await resolveAuth(request);
  if (!auth.ok) {
    return jsonError(auth.status, "UNAUTHORIZED", auth.message);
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

  const companyIdsParamPresent = sp.has("company_ids");
  const parsedCompanyIds = parseCommaUuids(sp.get("company_ids"));
  const legacySlugs = parseCommaSlugs(sp.get("companies"));
  const companyRaw = sp.get("company");
  const legacyCompany =
    companyRaw === "a" || companyRaw === "b" || companyRaw === "all"
      ? companyRaw
      : undefined;

  const client = await pool.connect();
  try {
    const filter = await resolveAccountsCompanyIdsFilter(client, {
      paramPresent: companyIdsParamPresent,
      parsedUuids: parsedCompanyIds,
    });

    let companyIds: string[] | null = null;
    if (filter.mode === "all") {
      companyIds = null;
    } else if (filter.mode === "none") {
      companyIds = [];
    } else {
      companyIds = filter.ids;
    }

    const { rows, total } = await listAccounts(client, {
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
