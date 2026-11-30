import { describe, expect, it } from "vitest";
import { findInciCasInconsistencies, validateMaterialIdentifiers } from "./materialIdentifiers";

const m = (code: string, inciName: string | undefined, casNumbers: string[], ecNumbers: string[] = []) => ({ code, inciName, casNumbers, ecNumbers });

describe("ECO-01.010 material identifier checks", () => {
  it("reports each CAS or EC number that fails format or check digit", () => {
    expect(validateMaterialIdentifiers(m("A", "Aqua", ["7732-18-5", "7732-18-4", "n/a"], ["231-791-2", "231-791-3"]))).toEqual([
      { kind: "invalid_cas", value: "7732-18-4", error: "INVALID_CHECK_DIGIT" },
      { kind: "invalid_cas", value: "n/a", error: "INVALID_FORMAT" },
      { kind: "invalid_ec", value: "231-791-3", error: "INVALID_CHECK_DIGIT" },
    ]);
    expect(validateMaterialIdentifiers(m("A", undefined, [], []))).toEqual([]);
  });

  it("flags the same INCI name with disjoint CAS numbers and a shared CAS with a different INCI name", () => {
    const library = [
      m("GLY-1", "Glycerin", ["56-81-5"]),
      m("GLY-2", " glycerin ", ["56-81-5"]),
      m("SLES-1", "Sodium Laureth Sulfate", ["9004-82-4"]),
      m("ETH-1", "Alcohol", ["64-17-5"]),
    ];
    expect(findInciCasInconsistencies(m("NEW", "GLYCERIN", ["64-17-5"]), library)).toEqual([
      { kind: "inci_cas_mismatch", inciName: "GLYCERIN", otherMaterialCode: "GLY-1", otherCasNumbers: ["56-81-5"] },
      { kind: "inci_cas_mismatch", inciName: "GLYCERIN", otherMaterialCode: "GLY-2", otherCasNumbers: ["56-81-5"] },
      { kind: "cas_inci_mismatch", casNumber: "64-17-5", otherMaterialCode: "ETH-1", otherInciName: "Alcohol" },
    ]);
    // Consistent, unknown, or self: no flags.
    expect(findInciCasInconsistencies(m("GLY-1", "Glycerin", ["56-81-5"]), library)).toEqual([]);
    expect(findInciCasInconsistencies(m("X", undefined, []), library)).toEqual([]);
    expect(findInciCasInconsistencies(m("NEW", "Glycerin", ["bad"]), library)).toEqual([]);
  });
});
