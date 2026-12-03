/** ECO-01.018 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ScaleUpCheckCard } from "./ScaleUpCheckCard";

vi.mock("@/lib/masterdata", () => ({
  listRecords: async () => [
    { schemaVersion: "1.0", code: "p1", formulaCode: "F-1", formulaVersion: 2, stepNumber: 1, temperatureMax: "90", criticalParameter: false, createdAt: "x", updatedAt: "x" },
    { schemaVersion: "1.0", code: "p2", formulaCode: "OTHER", formulaVersion: 2, stepNumber: 1, temperatureMax: "200", criticalParameter: false, createdAt: "x", updatedAt: "x" },
  ],
}));

describe("ScaleUpCheckCard", () => {
  it("labels fixture equipment and reports the version's out-of-range step only", async () => {
    render(<ScaleUpCheckCard formulaCode="F-1" formulaVersion={2} />);
    expect(screen.getByText(/example fixture data, not your plant/)).toBeInTheDocument();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Batch size (kg)"), "300");
    expect(await screen.findByText(/Missing data: Product density is not recorded/)).toBeInTheDocument();
    await user.type(screen.getByLabelText("Product density (kg/L)"), "1");
    expect(await screen.findByText(/Blocking: Step 1 needs temperature up to 90 °C; 500 L jacketed mixing vessel reaches 85 °C/)).toBeInTheDocument();
    expect(screen.queryByText(/200 °C/)).not.toBeInTheDocument();
    expect(screen.getByText("Batch volume 300 L")).toBeInTheDocument();
  });
});
