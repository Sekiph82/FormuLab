/**
 * ECO-01.012 — finished-product Safety Data Sheet draft (16 sections, GHS / REACH Annex II order).
 *
 * The generator fills only what FormuLab can state from its own records: product identity,
 * the GHS mixture result (`engine/ghsMixture.ts`), hazardous ingredients as concentration bands
 * (never the exact formula), and revision facts. Every other section starts empty with guidance
 * derived from the hazards found; a qualified person writes it. Nothing here invents first-aid,
 * transport or regulatory text, and the draft cannot be approved while any section is empty.
 */
import Decimal from "decimal.js";
import type { GhsIngredient, GhsMixtureResult } from "./ghsMixture";
import { normalizeCasIdentifier } from "../schemas/chemicalIdentifiers";
import type { MaterialHazardRecord } from "../schemas/safety";
import type { RawMaterial } from "../schemas/materials";

export const SDS_DRAFT_ENGINE_VERSION = "formulab-sds-draft-v1";

export const SDS_SECTION_TITLES = [
  "Identification",
  "Hazard(s) identification",
  "Composition / information on ingredients",
  "First-aid measures",
  "Fire-fighting measures",
  "Accidental release measures",
  "Handling and storage",
  "Exposure controls / personal protection",
  "Physical and chemical properties",
  "Stability and reactivity",
  "Toxicological information",
  "Ecological information",
  "Disposal considerations",
  "Transport information",
  "Regulatory information",
  "Other information",
] as const;

export interface SdsSection {
  number: number;
  title: string;
  /** Facts FormuLab can state; read-only. */
  generated: string;
  /** What the qualified person must cover; read-only. */
  guidance: string;
  /** The section text that will be approved. Starts as `generated` where that is enough. */
  text: string;
}

export interface SdsDraft {
  engineVersion: string;
  formulationId: string;
  versionId: string;
  productName: string;
  ghsReviewId?: string;
  sections: SdsSection[];
}

const BANDS: Array<[string, string]> = [["50", "≥ 50 – < 100 %"], ["25", "≥ 25 – < 50 %"], ["10", "≥ 10 – < 25 %"], ["5", "≥ 5 – < 10 %"], ["1", "≥ 1 – < 5 %"], ["0.1", "≥ 0.1 – < 1 %"]];

/** Concentration band for Section 3: the exact formula is not disclosed. */
export function concentrationBand(percent: string): string {
  const p = new Decimal(percent);
  return BANDS.find(([low]) => p.gte(low))?.[1] ?? "< 0.1 %";
}

const HEALTH = /^H3/;
const ENV = /^H4/;

export function buildSdsDraft(input: {
  formulationId: string;
  versionId: string;
  productName: string;
  ingredients: GhsIngredient[];
  materials: RawMaterial[];
  hazards: MaterialHazardRecord[];
  ghs: GhsMixtureResult;
  /** An approved GHS classification review for this version, if one exists. */
  ghsReviewId?: string;
  versionContentDigest?: string;
  now: string;
}): SdsDraft {
  const { ghs } = input;
  const hCodes = ghs.classifications.map((c) => c.hCode);
  const list = (codes: string[]) => (codes.length ? codes.join(", ") : "none from the calculation");

  const norm = (v: string) => {
    const r = normalizeCasIdentifier(v);
    return r.ok ? r.normalizedValue : v.trim();
  };
  const casCodes = (cas: string) => [...new Set(input.hazards.filter((h) => norm(h.casNumber) === cas && h.statementCode).map((h) => h.statementCode!.trim().toUpperCase()))];
  const nameFor = (cas: string) => {
    const m = input.materials.find((x) => x.casNumbers.some((c) => norm(c) === cas));
    return m?.inciName ?? m?.displayName ?? cas;
  };
  const hazardous = input.ingredients.filter((i) => casCodes(i.cas).length > 0 && new Decimal(i.percent).gte("0.1"));

  const s2 = [
    input.ghsReviewId ? `Classification approved in review ${input.ghsReviewId}.` : "Classification is a DRAFT: no approved GHS classification review exists for this version.",
    ...ghs.classifications.map((c) => `${c.hazardClass}, category ${c.category} (${c.hCode})`),
    ghs.signalWord ? `Signal word: ${ghs.signalWord}. Pictograms: ${ghs.pictograms.join(", ")}.` : "No label elements from the calculation.",
    ...ghs.supplemental,
  ].join("\n");
  const s3 = hazardous.length
    ? ["Mixture. Hazardous ingredients:", ...hazardous.map((i) => `${nameFor(i.cas)} — CAS ${i.cas} — ${concentrationBand(i.percent)} — ${casCodes(i.cas).join(", ")}`)].join("\n")
    : "Mixture. No ingredient with a recorded hazard at or above 0.1 %.";
  const s16 = [
    `Draft generated ${input.now} by ${SDS_DRAFT_ENGINE_VERSION} from formulation ${input.formulationId}, version ${input.versionId}.`,
    input.versionContentDigest ? `Version content digest (sha256): ${input.versionContentDigest}.` : "Version content digest: not recorded.",
    `Classification method: ${ghs.engineVersion} (CLP calculation method).`,
  ].join("\n");

  const health = hCodes.filter((h) => HEALTH.test(h));
  const env = hCodes.filter((h) => ENV.test(h));
  const spec: Array<[string, string, string?]> = [
    [`Product: ${input.productName} (formulation ${input.formulationId}, version ${input.versionId}).`, "Add product identifiers, relevant uses, supplier name and address, and an emergency telephone number."],
    [s2, "Confirm the classification and add precautionary statements for the hazards listed.", s2],
    [s3, "Confirm the ingredient list and bands against the supplier SDSs.", s3],
    ["", `Describe first aid by exposure route for: ${list(health)}.`],
    ["", "Describe suitable extinguishing media and special hazards; flammability of the mixture is not assessed by FormuLab."],
    ["", `Describe personal precautions, containment and clean-up${env.length ? `; environmental precautions for ${list(env)}` : ""}.`],
    ["", "Describe safe handling and storage conditions, including incompatibilities from the compatibility review."],
    ["", `Give exposure limits for ingredients that have them and the protection needed for: ${list(health)}.`],
    ["", "Enter measured properties of the finished product (appearance, pH, density, flash point if relevant). Unmeasured properties stay 'not determined'."],
    ["", "Describe reactivity, conditions and materials to avoid, and hazardous decomposition products."],
    ["", `Summarise toxicological information for: ${list(health)}.${ghs.notAssessed.length ? ` Not assessed by FormuLab: ${ghs.notAssessed.join("; ")}.` : ""}`],
    ["", `Summarise ecological information${env.length ? ` for ${list(env)}` : ""}; include biodegradability of surfactants where required.`],
    ["", "Describe waste treatment and packaging disposal."],
    ["", "Give UN number, proper shipping name, transport class and packing group, or state that the product is not regulated for transport. FormuLab does not determine transport classification."],
    ["", "List the regulations that apply in each market (for example detergent or cosmetic regulations)."],
    [s16, "Add revision history, abbreviations and the qualified person's details.", s16],
  ];
  return {
    engineVersion: SDS_DRAFT_ENGINE_VERSION,
    formulationId: input.formulationId,
    versionId: input.versionId,
    productName: input.productName,
    ghsReviewId: input.ghsReviewId,
    sections: SDS_SECTION_TITLES.map((title, i) => ({ number: i + 1, title, generated: spec[i][0], guidance: spec[i][1], text: spec[i][2] ?? "" })),
  };
}

/** Sections still empty; the draft cannot be approved until this is empty. */
export function incompleteSdsSections(draft: Pick<SdsDraft, "sections">): number[] {
  return draft.sections.filter((s) => !s.text.trim()).map((s) => s.number);
}
