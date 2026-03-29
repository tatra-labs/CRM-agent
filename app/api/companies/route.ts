import { NextResponse } from "next/server";

import { listCompaniesForTenant } from "@/lib/server/companies-repository";
import { jsonError } from "@/lib/server/errors";
import { getPool } from "@/lib/server/db";
import { resolveTenant } from "@/lib/server/tenant";

import type { CompaniesListResponse } from "@/lib/types/api";

export const runtime = "nodejs";

/**
 * Lists tenant-scoped companies (logical CSV sources). Populated as ingest jobs
 * create or attach rows (`doc/backend-design.md` §4.2b).
 */
export async function GET(request: Request) {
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
    const body: CompaniesListResponse = { data: [] };
    return NextResponse.json(body);
  }

  const client = await pool.connect();
  try {
    const data = await listCompaniesForTenant(client, tenant.tenantId);
    const body: CompaniesListResponse = { data };
    return NextResponse.json(body);
  } finally {
    client.release();
  }
}
