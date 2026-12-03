import { createHash } from "node:crypto";
import { canonicalizeForFingerprint } from "@formulab/shared";

/** SHA-256 of canonical JSON — the same canonicalization the shared engines use for fingerprints. */
export function sha256Json(value: unknown): string {
  return createHash("sha256").update(canonicalizeForFingerprint(value)).digest("hex");
}
