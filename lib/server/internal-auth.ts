/**
 * Internal job routes (`doc/backend-design.md` §6): `CRON_SECRET` via
 * `x-internal-secret` or `Authorization: Bearer`.
 */
export function verifyInternalSecret(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;

  const header = request.headers.get("x-internal-secret");
  if (header === secret) return true;

  const auth = request.headers.get("authorization");
  if (auth?.startsWith("Bearer ") && auth.slice(7).trim() === secret) {
    return true;
  }

  return false;
}
