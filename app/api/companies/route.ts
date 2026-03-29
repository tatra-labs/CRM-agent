import { NextResponse } from "next/server";

import { resolveAuth } from "@/lib/server/auth";
import { listCompanies } from "@/lib/server/companies-repository";
import { jsonError } from "@/lib/server/errors";
import { getPool } from "@/lib/server/db";

import type { CompaniesListResponse } from "@/lib/types/api";

export const runtime = "nodejs";

/**
 * Lists logical companies (CSV sources). Populated as ingest jobs add rows
 * (`doc/backend-design.md` §4.2b).
 */
export async function GET(request: Request) {
  const auth = await resolveAuth(request);
  if (!auth.ok) {
    return jsonError(auth.status, "UNAUTHORIZED", auth.message);
  }

  const pool = getPool();
  if (!pool) {
    const body: CompaniesListResponse = { data: [] };
    return NextResponse.json(body);
  }

  const client = await pool.connect();
  try {
    const data = await listCompanies(client);
    const body: CompaniesListResponse = { data };
    return NextResponse.json(body);
  } finally {
    client.release();
  }
}
