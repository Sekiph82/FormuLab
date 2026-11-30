/** ECO-01.012: an SDS draft is approvable only with every section written and an approved GHS
 *  classification of the same version; the renderer sends no reviewer identity. */
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FormulationLine, RawMaterial } from "@formulab/shared";
import { SdsDraftCard } from "./SdsDraftCard";

let actor: { userId: string; role: string; displayName: string } | null = { userId: "u2", role: "regulatory", displayName: "Reg" };
let ghsReviews: unknown[] = [];
const bridge = { upsertRecords: vi.fn() };
vi.mock("@/lib/currentActor", () => ({ useTrustedActor: () => actor }));
vi.mock("@/lib/download", () => ({ saveTextWithFeedback: vi.fn() }));
vi.mock("@/lib/masterdata", () => ({
  listRecords: async (c: string) =>
    c === "material_hazard_records"
      ? [{ schemaVersion: "1.0", id: "hz", casNumber: "64-17-5", statementCode: "H314", category: "1B", hazardClass: "skin_corrosion", pictograms: [], verificationStatus: "verified", effectiveFrom: "2026-01-01" }]
      : c === "ghs_classification_reviews" ? ghsReviews : [],
  upsertRecords: (c: string, r: unknown[]) => bridge.upsertRecords(c, r),
}));

const materials = [{ code: "M-A", displayName: "Acid", casNumbers: ["64-17-5"], ecNumbers: [] }] as unknown as RawMaterial[];
const lines: FormulationLine[] = [{ id: "a", lineNumber: 1, phase: "A", displayName: "Acid", percent: "3", isQsToHundred: false, functions: [], materialCode: "M-A", provenance: { origin: "chemist_override", evidenceClaimIds: [] } }];

beforeEach(() => {
  bridge.upsertRecords.mockReset().mockResolvedValue({ inserted: 1 });
  ghsReviews = [];
});

describe("SdsDraftCard", () => {
  it("prefills what FormuLab knows and blocks approval until the sections are written and GHS is approved", async () => {
    render(<SdsDraftCard formulationId="f1" productName="Cleaner" versionId="v1" lines={lines} materials={materials} />);
    expect(await screen.findByDisplayValue(/Acid — CAS 64-17-5 — ≥ 1 – < 5 % — H314/)).toBeInTheDocument();
    expect(screen.getByText(/Sections still empty: 1, 4, 5/)).toBeInTheDocument();
    expect(screen.getByText(/An approved GHS classification of this version is needed/)).toBeInTheDocument();
    await userEvent.setup().type(screen.getByLabelText(/Reason for your decision/), "x");
    expect(screen.getByRole("button", { name: /Approve SDS/ })).toBeDisabled();
  });

  it("approves once every section is written on an approved GHS classification", async () => {
    ghsReviews = [{ schemaVersion: "1.0", id: "ghs-7", formulationId: "f1", versionId: "v1", decision: "approved", classification: {}, justification: "ok" }];
    render(<SdsDraftCard formulationId="f1" productName="Cleaner" versionId="v1" lines={lines} materials={materials} />);
    await screen.findByText(/^1\. Identification/);
    for (const box of screen.getAllByPlaceholderText(/To be written by the qualified person/)) {
      if (!(box as HTMLTextAreaElement).value) fireEvent.change(box, { target: { value: "Written by the qualified person." } });
    }
    expect(await screen.findByDisplayValue(/approved in review ghs-7/)).toBeInTheDocument();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/Reason for your decision/), "Complete.");
    await user.click(screen.getByRole("button", { name: /Approve SDS/ }));
    const [collection, records] = bridge.upsertRecords.mock.calls[0];
    expect(collection).toBe("sds_reviews");
    expect(records[0]).toMatchObject({ formulationId: "f1", versionId: "v1", ghsReviewId: "ghs-7", decision: "approved" });
    expect(records[0]).not.toHaveProperty("reviewerName");
    expect(records[0].document.sections).toHaveLength(16);
  });
});
