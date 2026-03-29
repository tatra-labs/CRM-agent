/**
 * Optional API key auth for this test deployment (`doc/backend-design.md` §2).
 * Set `TATRA_API_KEY` in env; when present, requests that send `Authorization: Bearer`
 * must match. Same-origin assessment UI often omits Bearer — still allowed.
 */
export type AuthResolution =
  | { ok: true }
  | { ok: false; status: 401; message: string };

export async function resolveAuth(_request: Request): Promise<AuthResolution> {
  const expected = process.env.TATRA_API_KEY?.trim();
  if (!expected) {
    return { ok: true };
  }

  const auth = _request.headers.get("authorization");
  if (!auth?.startsWith("Bearer ")) {
    return { ok: true };
  }

  const token = auth.slice(7).trim();
  if (token !== expected) {
    return { ok: false, status: 401, message: "Invalid API key" };
  }

  return { ok: true };
}
