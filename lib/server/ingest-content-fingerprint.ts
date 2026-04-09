import { createHash } from "node:crypto";

/** SHA-256 hex of raw file bytes — used to skip duplicate uploads per company. */
export function fingerprintIngestFileContent(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex");
}
