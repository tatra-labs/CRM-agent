import { NextResponse } from "next/server";

import type { CompaniesListResponse } from "@/lib/types/api";

/**
 * Lists tenant-scoped companies (logical CSV sources). Populated as ingest jobs
 * create or attach rows (`doc/backend-design.md` §4.2b). Stub returns [] until
 * Postgres is wired.
 */
export async function GET(): Promise<NextResponse<CompaniesListResponse>> {
  const body: CompaniesListResponse = { data: [] };
  return NextResponse.json(body);
}
