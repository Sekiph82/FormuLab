/** ECO-01.013: declaration entry parsing, verification gating and the formula card. */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FormulationLine, FragranceDeclaration, RawMaterial } from "@formulab/shared";
import { FragranceDeclarationsPanel, parseAllergens, parseIfraLevels } from "./FragranceDeclarationsPanel";
import { FragranceComplianceCard } from "./FragranceComplianceCard";

let actor: { userId: string; role: string; displayName: string } | null = null;
let stored: FragranceDeclaration[] = [];
const upsert = vi.fn();
vi.mock("@/lib/currentActor", () => ({ useTrustedActor: () => actor }));
vi.mock("@/lib/masterdata", () => ({
  listRecords: async () => stored,
  upsertRecords: (c: string, r: unknown[]) => upsert(c, r),
}));

const declaration: FragranceDeclaration = {
  schemaVersion: "1.0", id: "fd-1", materialCode: "FR-A", documentReference: "IFRA CoC 117", issuedAt: "2026-01-10",
  ifraMaxUsePercent: { "9": "0.5" }, allergens: [{ name: "Limonene", casNumber: "5989-27-5", percentInFragrance: "2" }],
  rightsBasis: "supplier_document", verificationStatus: "not_verified",
};

beforeEach(() => {
  upsert.mockReset().mockResolvedValue({ inserted: 1 });
  stored = [];
});

describe("fragrance declaration entry", () => {
  it("parses IFRA levels and allergen lines and names the first bad line", () => {
    expect(parseIfraLevels("9=1.5\n 5a = 0.4 ")).toEqual({ "9": "1.5", "5A": "0.4" });
    expect(parseIfraLevels("9=lots")).toEqual({ bad: "9=lots" });
    expect(parseAllergens("Limonene; 5989-27-5; 2\nCitral; 0.1")).toEqual([
      { name: "Limonene", casNumber: "5989-27-5", percentInFragrance: "2" },
      { name: "Citral", casNumber: undefined, percentInFragrance: "0.1" },
    ]);
    expect(parseAllergens("Limonene")).toEqual({ bad: "Limonene" });
  });

  it("saves new declarations unverified and offers verification only to a role with verify rights", async () => {
    stored = [declaration];
    actor = { userId: "u1", role: "researcher", displayName: "R" };
    const { unmount } = render(<FragranceDeclarationsPanel materialCode="FR-A" />);
    expect(await screen.findByText(/IFRA CoC 117/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Verify against the document/ })).not.toBeInTheDocument();
    unmount();

    actor = { userId: "u2", role: "production_manager", displayName: "PM" };
    render(<FragranceDeclarationsPanel materialCode="FR-A" />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /Verify against the document/ }));
    expect(upsert.mock.calls[0][1][0]).toMatchObject({ materialCode: "FR-A", verificationStatus: "verified" });
    expect(upsert.mock.calls[0][1][0].id).not.toBe("fd-1");
  });
});

describe("FragranceComplianceCard", () => {
  const materials = [{ code: "FR-A", functions: ["fragrance"] }, { code: "BASE", functions: [] }] as unknown as RawMaterial[];
  const line = (id: string, materialCode: string, percent: string): FormulationLine => ({
    id, lineNumber: 1, phase: "A", displayName: id, percent, isQsToHundred: false, functions: [], materialCode,
    provenance: { origin: "chemist_override", evidenceClaimIds: [] },
  });

  it("is hidden without fragrance and reports an IFRA exceedance from a verified certificate", async () => {
    stored = [{ ...declaration, verificationStatus: "verified" }];
    const { container, unmount } = render(<FragranceComplianceCard lines={[line("Base", "BASE", "100")]} materials={materials} />);
    expect(container).toBeEmptyDOMElement();
    unmount();

    render(<FragranceComplianceCard lines={[line("Perfume", "FR-A", "0.8"), line("Base", "BASE", "99.2")]} materials={materials} />);
    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText(/Product type/), "rinse_off");
    await user.type(screen.getByLabelText(/IFRA category/), "9");
    expect(await screen.findByText(/Perfume at 0.8% exceeds its certified IFRA level of 0.5% for category 9/)).toBeInTheDocument();
    expect(screen.getByText("0.016%")).toBeInTheDocument();
    expect(screen.getByText(/Must be labelled/)).toBeInTheDocument();
  });
});
