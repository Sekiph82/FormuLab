/** ECO-01.010: CAS/EC check digits gate saving; INCI/CAS library mismatches are review flags. */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { RawMaterial } from "@formulab/shared";
import { MaterialEditor } from "./MaterialEditor";

vi.mock("@/lib/masterdata", () => ({ listRecords: vi.fn(async () => []) }));

const NOW = "2026-11-30T00:00:00Z";
const material = (over: Partial<RawMaterial> & { code: string }): RawMaterial => ({
  schemaVersion: "1.0", displayName: over.code, casNumbers: [], ecNumbers: [], documents: [], regulatoryStatuses: [],
  hazardClassifications: [], allergens: [], incompatibilities: [], substituteCodes: [], functions: [],
  activeMatterState: "missing", active: true, createdAt: NOW, updatedAt: NOW, ...over,
});

describe("MaterialEditor identifier checks", () => {
  it("blocks saving a newly entered CAS number whose check digit is wrong", async () => {
    const onSave = vi.fn();
    render(<MaterialEditor material={material({ code: "M-1" })} suppliers={[]} onCancel={() => {}} onSave={onSave} />);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/^CAS/i), "7732-18-4");
    expect(await screen.findByRole("alert")).toHaveTextContent(/7732-18-4.*check digit/);
    expect(screen.getByRole("button", { name: /^Save$/ })).toBeDisabled();

    await user.clear(screen.getByLabelText(/^CAS/i));
    await user.type(screen.getByLabelText(/^CAS/i), "7732-18-5");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^Save$/ }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ casNumbers: ["7732-18-5"] }));
  });

  it("shows but does not block an invalid CAS number that was already stored, and flags library mismatches", async () => {
    const stored = material({ code: "M-2", inciName: "Glycerin", casNumbers: ["64-17-5", "56-81-4"] });
    const library = [stored, material({ code: "GLY-1", inciName: "Glycerin", casNumbers: ["56-81-5"] })];
    render(<MaterialEditor material={stored} suppliers={[]} onCancel={() => {}} onSave={() => {}} library={library} />);
    expect(screen.getByRole("alert")).toHaveTextContent("56-81-4");
    expect(screen.getByText(/GLY-1 has the same INCI name/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Save$/ })).not.toBeDisabled();
  });
});
