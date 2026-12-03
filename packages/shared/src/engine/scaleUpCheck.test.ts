import { describe, expect, it } from "vitest";
import { checkScaleUp, SCALE_UP_LINE_FIXTURES } from "./scaleUpCheck";
import type { ProcessParameter } from "../schemas/dataExchange";

const step = (n: number, over: Partial<ProcessParameter>): ProcessParameter => ({
  schemaVersion: "1.0", code: `s${n}`, formulaCode: "F", formulaVersion: 1, stepNumber: n, criticalParameter: false,
  createdAt: "2026-12-03", updatedAt: "2026-12-03", ...over,
});
const [line500, line5000] = SCALE_UP_LINE_FIXTURES;
const blocking = (r: ReturnType<typeof checkScaleUp>) => r.findings.filter((f) => f.severity === "blocking").map((f) => f.message);

describe("ECO-01.018 scale-up check", () => {
  it("passes a batch and process that fit the line, and says it used fixture equipment", () => {
    const r = checkScaleUp({ batchKg: "400", densityKgPerL: "1.02", line: line500, steps: [step(1, { temperatureTarget: "70", mixingSpeedTarget: "80" }), step(2, { equipmentType: "homogenizer", mixingSpeedMax: "2500" })] });
    expect(r.batchVolumeL).toBe("392.16");
    expect(blocking(r)).toEqual([]);
    expect(r.complete).toBe(true);
    expect(r.findings.map((f) => f.message).join(" ")).toMatch(/fixture equipment/);
  });

  it("blocks overfill, out-of-range temperature or speed, and missing equipment", () => {
    const r = checkScaleUp({ batchKg: "5000", densityKgPerL: "1", line: line5000, steps: [
      step(1, { temperatureMin: "60", temperatureMax: "80", mixingSpeedTarget: "90" }),
      step(2, { equipmentType: "homogenizer" }),
    ] });
    expect(blocking(r)).toEqual([
      "Batch volume 5000 L exceeds the 5,000 L mixing vessel working volume of 4500 L.",
      "Step 1 needs temperature up to 80 °C; 5,000 L mixing vessel reaches 60 °C.",
      "Step 1 needs mixing speed up to 90 rpm; 5,000 L mixing vessel reaches 60 rpm.",
      "Step 2 needs homogenizer, which Example 5,000 L liquids line (fixture, not real plant data) does not have.",
    ]);
  });

  it("warns on underfill and never assumes a density or a limit", () => {
    const under = checkScaleUp({ batchKg: "100", densityKgPerL: "1", line: line500, steps: [step(1, { mixingTimeMinutes: "30" })] });
    expect(under.findings.map((f) => f.severity)).toContain("warning");
    expect(under.findings.map((f) => f.message).join(" ")).toMatch(/below the 500 L jacketed mixing vessel minimum/);
    const noDensity = checkScaleUp({ batchKg: "100", line: line500, steps: [step(1, { equipmentType: "homogenizer", temperatureMin: "20" })] });
    expect(noDensity.batchVolumeL).toBeUndefined();
    expect(noDensity.findings.filter((f) => f.severity === "gap").map((f) => f.message)).toEqual([
      "Product density is not recorded, so the batch volume and vessel fill cannot be checked.",
      "Inline homogeniser: minimum temperature is not recorded.",
    ]);
    expect(noDensity.complete).toBe(false);
    expect(checkScaleUp({ batchKg: "300", densityKgPerL: "1", line: line500, steps: [] }).complete).toBe(false);
  });
});
