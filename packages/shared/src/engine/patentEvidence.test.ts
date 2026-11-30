import { describe, expect, it } from "vitest";
import { PATENT_EVIDENCE_NOTICE, patentEvidenceFields } from "./patentEvidence";
import { regulatoryDossierEvidenceItemSchema } from "../schemas/dossier";

describe("ECO-01.014 patent evidence", () => {
  it("maps a hit to unverified patent_reference evidence that always carries the no-legal-conclusion notice", () => {
    const f = patentEvidenceFields({ id: "WO2011117023", title: "SHAMPOO", inventors: "MURRAY A", publicationDate: "2011-02-14", url: "https://europepmc.org/article/PAT/WO2011117023" }, "shampoo dendrimer");
    expect(f).toMatchObject({ evidenceType: "patent_reference", sourceType: "public_patent_search", documentNumber: "WO2011117023", issuedAt: "2011-02-14" });
    expect(f.description).toContain(PATENT_EVIDENCE_NOTICE);
    expect(f.description).toContain("Search: shampoo dendrimer");
    const parsed = regulatoryDossierEvidenceItemSchema.safeParse({
      schemaVersion: "1.0", id: "e1", dossierId: "d1", formulationId: "f1", formulaVersionId: "v1", jurisdictions: ["KE"],
      ...f, createdBy: "u1", createdAt: "2026-11-30T00:00:00Z", updatedAt: "2026-11-30T00:00:00Z",
    });
    expect(parsed.success).toBe(true);
  });
});
