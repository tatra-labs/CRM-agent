import { randomUUID } from "node:crypto";

import type { PoolClient } from "pg";

/** Stable slug from display name — matches `INSERT` paths (`company_a` → `company-a`). */
export function slugifyCompanyName(name: string): string {
  const s = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return s.length > 0 ? s : "company";
}

/**
 * Find company by case-insensitive name, or insert with a unique slug
 * (`doc/backend-design.md` §2.4).
 */
export async function resolveOrCreateCompany(
  client: PoolClient,
  companyName: string,
): Promise<{ id: string; slug: string; name: string }> {
  const trimmed = companyName.trim();
  if (!trimmed) {
    throw new Error("company_name is required");
  }

  const slugCandidate = slugifyCompanyName(trimmed);
  const found = await client.query<{ id: string; slug: string; name: string }>(
    `
    SELECT id, slug, name FROM companies
    WHERE lower(trim(name)) = lower(trim($1))
       OR lower(slug) = lower($2)
    LIMIT 1
    `,
    [trimmed, slugCandidate],
  );

  if (found.rows[0]) {
    return found.rows[0];
  }

  const base = slugifyCompanyName(trimmed);
  for (let attempt = 0; attempt < 8; attempt++) {
    const slug = attempt === 0 ? base : `${base}-${attempt}`;
    try {
      const ins = await client.query<{ id: string; slug: string; name: string }>(
        `
        INSERT INTO companies (slug, name)
        VALUES ($1, $2)
        RETURNING id, slug, name
        `,
        [slug, trimmed],
      );
      return ins.rows[0]!;
    } catch (e: unknown) {
      const code = (e as { code?: string })?.code;
      if (code !== "23505") throw e;
    }
  }

  const fallback = `${base}-${randomUUID().slice(0, 8)}`;
  const ins = await client.query<{ id: string; slug: string; name: string }>(
    `
    INSERT INTO companies (slug, name)
    VALUES ($1, $2)
    RETURNING id, slug, name
    `,
    [fallback, trimmed],
  );
  return ins.rows[0]!;
}
