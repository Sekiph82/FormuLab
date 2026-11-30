/**
 * ECO-01.005 — the immutable content digest of a saved formulation version.
 *
 * Distinct from `generatedSource.formulaFingerprint`, which identifies a Phase-14 generation
 * card. This digest covers what the formula *is*: its formulation, basis batch and every line,
 * exactly as stored. Status, approvals and snapshots are left out on purpose, so a version saved
 * only to record an approval carries the same digest as the content it approves, and any change
 * to a line, percentage or material yields a different digest.
 *
 * Shared by the desktop and the FormuLab server so both compute and verify the same value; the
 * ERP release package (ECO-03.007) carries this digest.
 */
import { canonicalizeForFingerprint, sha256Hex } from "./datasetManifestBuilder";
import type { FormulationVersion, VersionContentHash } from "../schemas/formulation";

export const VERSION_CONTENT_SCOPE = "formulab.version-content.v1" as const;

/** The exact content the digest covers. */
export function versionContent(version: Pick<FormulationVersion, "formulationId" | "basisBatchKg" | "lines">) {
  return {
    scope: VERSION_CONTENT_SCOPE,
    formulationId: version.formulationId,
    basisBatchKg: version.basisBatchKg,
    lines: version.lines,
  };
}

export async function computeVersionContentHash(
  version: Pick<FormulationVersion, "formulationId" | "basisBatchKg" | "lines">,
): Promise<VersionContentHash> {
  return {
    algorithm: "sha256",
    canonicalization: "formulab-canonical-json-v1",
    scope: VERSION_CONTENT_SCOPE,
    digest: await sha256Hex(canonicalizeForFingerprint(versionContent(version))),
  };
}

export type VersionContentCheck = "valid" | "mismatch" | "absent";

/** "absent" for a version saved before digests existed (still readable, never approvable). */
export async function verifyVersionContentHash(version: FormulationVersion): Promise<VersionContentCheck> {
  if (!version.contentHash) return "absent";
  const expected = await computeVersionContentHash(version);
  return expected.digest === version.contentHash.digest ? "valid" : "mismatch";
}
