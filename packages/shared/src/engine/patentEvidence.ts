/**
 * ECO-01.014 — patent references as dossier evidence.
 *
 * Patents come from the public Europe PMC patent index (src-tauri/src/patents.rs). A hit becomes
 * an unverified `patent_reference` evidence item with its publication number, inventors and link.
 * FormuLab draws no legal conclusion: a patent reference is never a freedom-to-operate, validity or
 * infringement finding, and the notice below travels with every item.
 */
export const PATENT_EVIDENCE_NOTICE =
  "Patent reference for prior-art awareness only. Not a freedom-to-operate, validity or infringement opinion; legal assessment requires a qualified patent professional.";

export interface PatentHit {
  /** Publication number, e.g. "WO2011117023". */
  id: string;
  title: string;
  inventors?: string;
  publicationDate?: string;
  url: string;
}

/** Fields for `addDraftEvidence` (engine/regulatoryDossier.ts), minus the dossier context. */
export function patentEvidenceFields(hit: PatentHit, query: string) {
  return {
    evidenceType: "patent_reference" as const,
    sourceType: "public_patent_search" as const,
    documentType: "patent",
    title: hit.title,
    documentNumber: hit.id,
    issuer: "Europe PMC patent index",
    issuedAt: hit.publicationDate,
    description: [hit.inventors ? `Inventors: ${hit.inventors}` : undefined, `Search: ${query}`, hit.url, PATENT_EVIDENCE_NOTICE].filter(Boolean).join("\n"),
  };
}
