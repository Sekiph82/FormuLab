/** ECO-01.017: adding a test definition from an efficacy/challenge template. */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TestDefinitionsPanel } from "./TestDefinitionsPanel";

const upsert = vi.fn().mockResolvedValue({ inserted: 1 });
vi.mock("@/lib/masterdata", () => ({
  listRecordsSeeded: async () => [],
  upsertRecords: (c: string, r: unknown[]) => upsert(c, r),
}));

describe("TestDefinitionsPanel efficacy templates", () => {
  it("creates an unverified definition with the method reference and no acceptance criteria", async () => {
    render(<TestDefinitionsPanel />);
    const user = userEvent.setup();
    expect(screen.getByRole("button", { name: "Add from template" })).toBeDisabled();
    await user.selectOptions(screen.getByLabelText("Add from efficacy template…"), "TPL-PET");
    await user.click(screen.getByRole("button", { name: "Add from template" }));
    const [collection, records] = upsert.mock.calls[0];
    expect(collection).toBe("test_definitions");
    expect(records[0]).toMatchObject({ name: "Preservative efficacy (challenge) test", verificationStatus: "not_verified", requiredAttachment: true });
    expect(records[0].methodReference).toMatch(/ISO 11930/);
    expect(records[0].minimum ?? records[0].maximum ?? records[0].passFailLogic).toBeUndefined();
    expect(await screen.findByDisplayValue("Preservative efficacy (challenge) test")).toBeInTheDocument();
  });
});
