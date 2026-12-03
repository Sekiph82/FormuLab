/**
 * ECO-01.018 — engineering scale-up check of a formula version's process against explicit equipment
 * constraints.
 *
 * Equipment is ERP master data (`docs/audits/FORMULAB_DATA_OWNERSHIP_MATRIX.csv`), and the ERP contract
 * has no equipment message yet, so FormuLab checks against clearly labelled fixture lines until the
 * ERP publishes equipment data; live acceptance depends on that. Unknown limits stay unknown and are
 * reported as gaps, never assumed.
 */
import Decimal from "decimal.js";
import type { ProcessParameter } from "../schemas/dataExchange";

export interface EquipmentItem {
  code: string;
  name: string;
  /** Matches `ProcessParameter.equipmentType`, e.g. "mixing_vessel", "homogenizer". */
  equipmentType: string;
  workingVolumeMinL?: string;
  workingVolumeMaxL?: string;
  temperatureMinC?: string;
  temperatureMaxC?: string;
  speedMinRpm?: string;
  speedMaxRpm?: string;
}

export interface ProductionLine {
  code: string;
  name: string;
  source: "fixture" | "erp";
  equipment: EquipmentItem[];
}

export interface ScaleUpFinding {
  severity: "blocking" | "warning" | "gap";
  stepNumber?: number;
  message: string;
}

export interface ScaleUpResult {
  batchVolumeL?: string;
  findings: ScaleUpFinding[];
  /** False while any gap remains. */
  complete: boolean;
  source: ProductionLine["source"];
}

/** Example lines for development and demonstration only; replaced by ERP equipment data when it exists. */
export const SCALE_UP_LINE_FIXTURES: ProductionLine[] = [
  {
    code: "FIXTURE-LINE-500",
    name: "Example 500 L liquids line (fixture, not real plant data)",
    source: "fixture",
    equipment: [
      { code: "FX-V500", name: "500 L jacketed mixing vessel", equipmentType: "mixing_vessel", workingVolumeMinL: "150", workingVolumeMaxL: "450", temperatureMinC: "5", temperatureMaxC: "85", speedMinRpm: "20", speedMaxRpm: "120" },
      { code: "FX-HOM", name: "Inline homogeniser", equipmentType: "homogenizer", speedMinRpm: "1000", speedMaxRpm: "3000", temperatureMaxC: "70" },
    ],
  },
  {
    code: "FIXTURE-LINE-5000",
    name: "Example 5,000 L liquids line (fixture, not real plant data)",
    source: "fixture",
    equipment: [
      { code: "FX-V5000", name: "5,000 L mixing vessel", equipmentType: "mixing_vessel", workingVolumeMinL: "1500", workingVolumeMaxL: "4500", temperatureMinC: "10", temperatureMaxC: "60", speedMinRpm: "10", speedMaxRpm: "60" },
    ],
  },
];

const d = (v?: string) => (v === undefined || v === "" ? undefined : new Decimal(v));

export function checkScaleUp(input: { batchKg: string; densityKgPerL?: string; steps: ProcessParameter[]; line: ProductionLine }): ScaleUpResult {
  const findings: ScaleUpFinding[] = [];
  const batch = new Decimal(input.batchKg);
  const density = d(input.densityKgPerL);
  const vessel = input.line.equipment.find((e) => e.equipmentType === "mixing_vessel");
  let batchVolumeL: Decimal | undefined;

  if (!density || density.lte(0)) {
    findings.push({ severity: "gap", message: "Product density is not recorded, so the batch volume and vessel fill cannot be checked." });
  } else {
    batchVolumeL = batch.dividedBy(density);
    if (!vessel) findings.push({ severity: "blocking", message: `${input.line.name} has no mixing vessel.` });
    else {
      const max = d(vessel.workingVolumeMaxL);
      const min = d(vessel.workingVolumeMinL);
      if (!max || !min) findings.push({ severity: "gap", message: `${vessel.name}: working volume limits are not recorded.` });
      if (max && batchVolumeL.gt(max)) findings.push({ severity: "blocking", message: `Batch volume ${batchVolumeL.toDecimalPlaces(1)} L exceeds the ${vessel.name} working volume of ${max} L.` });
      if (min && batchVolumeL.lt(min)) findings.push({ severity: "warning", message: `Batch volume ${batchVolumeL.toDecimalPlaces(1)} L is below the ${vessel.name} minimum working volume of ${min} L; the agitator may not be covered.` });
    }
  }

  if (input.steps.length === 0) findings.push({ severity: "gap", message: "The version has no recorded process steps to check." });
  for (const step of [...input.steps].sort((a, b) => a.stepNumber - b.stepNumber)) {
    const type = step.equipmentType?.trim() || "mixing_vessel";
    const eq = input.line.equipment.find((e) => e.equipmentType === type);
    if (!eq) {
      findings.push({ severity: "blocking", stepNumber: step.stepNumber, message: `Step ${step.stepNumber} needs ${type}, which ${input.line.name} does not have.` });
      continue;
    }
    const limit = (label: string, unit: string, lo: string | undefined, hi: string | undefined, stepLo?: string, stepHi?: string) => {
      const sLo = d(stepLo);
      const sHi = d(stepHi);
      if (!sLo && !sHi) return;
      const eLo = d(lo);
      const eHi = d(hi);
      if (sHi && !eHi) findings.push({ severity: "gap", stepNumber: step.stepNumber, message: `${eq.name}: maximum ${label} is not recorded.` });
      if (sLo && !eLo) findings.push({ severity: "gap", stepNumber: step.stepNumber, message: `${eq.name}: minimum ${label} is not recorded.` });
      if (sHi && eHi && sHi.gt(eHi)) findings.push({ severity: "blocking", stepNumber: step.stepNumber, message: `Step ${step.stepNumber} needs ${label} up to ${sHi} ${unit}; ${eq.name} reaches ${eHi} ${unit}.` });
      if (sLo && eLo && sLo.lt(eLo)) findings.push({ severity: "blocking", stepNumber: step.stepNumber, message: `Step ${step.stepNumber} needs ${label} down to ${sLo} ${unit}; ${eq.name} goes no lower than ${eLo} ${unit}.` });
    };
    limit("temperature", "°C", eq.temperatureMinC, eq.temperatureMaxC, step.temperatureMin ?? step.temperatureTarget, step.temperatureMax ?? step.temperatureTarget);
    limit("mixing speed", "rpm", eq.speedMinRpm, eq.speedMaxRpm, step.mixingSpeedMin ?? step.mixingSpeedTarget, step.mixingSpeedMax ?? step.mixingSpeedTarget);
  }

  if (input.steps.some((s) => s.mixingTimeMinutes || s.holdTimeMinutes)) {
    findings.push({ severity: "warning", message: "Mixing, hold and heat-up times do not scale linearly with batch size; confirm them at pilot scale." });
  }
  if (input.line.source === "fixture") findings.push({ severity: "warning", message: "Checked against fixture equipment, not real plant data; live acceptance needs ERP equipment data." });

  return { batchVolumeL: batchVolumeL?.toDecimalPlaces(2).toString(), findings, complete: !findings.some((f) => f.severity === "gap"), source: input.line.source };
}
