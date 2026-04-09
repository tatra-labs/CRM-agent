/**
 * Optional API key auth (`doc/backend-design.md` §2, `plan/backend_plan.md` §9).
 *
 * - If **`TATRA_API_KEY`** is unset: all requests allowed (assessment / same-origin UI).
 * - If set: requests **without** `Authorization` are still allowed; requests **with**
 *   `Authorization: Bearer <token>` must match or receive **401**.
 *
 * Company / row scope is enforced separately via **`session_company_scope`** and
 * **`GET /api/accounts?company_ids`** (intersected with `companies`), not via this key.
 */
export type AuthResolution =
  | { ok: true }
  | { ok: false; status: 401; message: string };

export async function resolveAuth(request: Request): Promise<AuthResolution> {
  const expected = process.env.TATRA_API_KEY?.trim();
  if (!expected) {
    return { ok: true };
  }

  const auth = request.headers.get("authorization");
  if (!auth?.toLowerCase().startsWith("bearer ")) {
    return { ok: true };
  }

  const token = auth.slice(7).trim();
  if (token !== expected) {
    return { ok: false, status: 401, message: "Invalid API key" };
  }

  return { ok: true };
}
