/**
 * ECO-01.017 — efficacy and preservative challenge test templates, linked to the claim categories
 * they can substantiate.
 *
 * A template names the method standard by its public reference only. It ships no acceptance
 * criteria: the numeric criteria live in the (licensed) standard, so the lab enters them from its
 * own copy, and every test definition created from a template starts `not_verified` until a person
 * confirms it. Accredited execution and certification stay outside FormuLab.
 */
import type { ClaimCategory } from "../schemas/claimsLabels";
import type { TestDefinition } from "../schemas/testDefinitions";

export interface EfficacyTestTemplate {
  code: string;
  name: string;
  category: string;
  methodReference: string;
  description: string;
  resultType: TestDefinition["resultType"];
  timePoint?: string;
  /** Claim categories this kind of test is commonly used to substantiate. */
  substantiates: ClaimCategory[];
  /** Also wanted as dossier evidence for preserved water-based products, independent of claims. */
  productSafety?: boolean;
}

export const EFFICACY_TEST_TEMPLATES: EfficacyTestTemplate[] = [
  {
    code: "TPL-PET",
    name: "Preservative efficacy (challenge) test",
    category: "microbiology",
    methodReference: "ISO 11930 / USP <51> / Ph. Eur. 5.1.3 — choose one; enter organisms, time points and log-reduction criteria from your copy of the standard",
    description: "Inoculate the product with the standard's challenge organisms and count survivors at each time point.",
    resultType: "pass_fail",
    timePoint: "28d",
    substantiates: [],
    productSafety: true,
  },
  {
    code: "TPL-BACT-SUSP",
    name: "Bactericidal suspension test",
    category: "microbiology",
    methodReference: "EN 1276 (or the method your market requires) — enter test organisms, contact time and required log reduction from the standard",
    description: "Quantitative suspension test of bactericidal activity under the stated conditions.",
    resultType: "pass_fail",
    substantiates: ["antibacterial", "antimicrobial", "germ_kill", "disinfectant"],
  },
  {
    code: "TPL-YEAST-SUSP",
    name: "Fungicidal / yeasticidal suspension test",
    category: "microbiology",
    methodReference: "EN 1650 (or the method your market requires) — enter organisms, contact time and criteria from the standard",
    description: "Quantitative suspension test of fungicidal or yeasticidal activity.",
    resultType: "pass_fail",
    substantiates: ["antimicrobial", "disinfectant"],
  },
  {
    code: "TPL-VIRUCIDAL",
    name: "Virucidal suspension test",
    category: "microbiology",
    methodReference: "EN 14476 (or the method your market requires) — enter viruses, contact time and criteria from the standard",
    description: "Quantitative suspension test of virucidal activity.",
    resultType: "pass_fail",
    substantiates: ["disinfectant", "germ_kill"],
  },
  {
    code: "TPL-STAIN",
    name: "Stain removal performance test",
    category: "performance",
    methodReference: "ASTM D4265 or an in-house method — record stains, substrate, wash conditions and the reference product",
    description: "Compare stain removal against a reference product under controlled conditions.",
    resultType: "numeric",
    substantiates: ["stain_removal", "performance", "comparative"],
  },
  {
    code: "TPL-ODOUR",
    name: "Odour control sensory evaluation",
    category: "sensory",
    methodReference: "In-house panel method — record panel size, malodour, scale and statistics",
    description: "Trained-panel evaluation of malodour reduction against an untreated control.",
    resultType: "numeric",
    substantiates: ["odor_control", "long_lasting"],
  },
  {
    code: "TPL-HRIPT",
    name: "Human repeat insult patch test (HRIPT)",
    category: "dermatology",
    methodReference: "HRIPT protocol of an accredited clinical laboratory — ethics approval and panel size recorded by that laboratory",
    description: "Clinical assessment of irritation and sensitisation potential under dermatological supervision.",
    resultType: "pass_fail",
    substantiates: ["dermatological", "hypoallergenic", "sensitive", "baby_safe"],
  },
  {
    code: "TPL-BIODEG",
    name: "Ready biodegradability",
    category: "environment",
    methodReference: "OECD 301 (choose the sub-method) — enter the pass level and time window from the guideline",
    description: "Ready biodegradability of the surfactant system or finished product.",
    resultType: "pass_fail",
    timePoint: "28d",
    substantiates: ["biodegradable", "eco"],
  },
];

/** Templates suggested for a claim category; empty when FormuLab has none for it. */
export function templatesForClaim(category: ClaimCategory | undefined): EfficacyTestTemplate[] {
  return category ? EFFICACY_TEST_TEMPLATES.filter((t) => t.substantiates.includes(category)) : [];
}

/** A new, unverified test definition from a template. Criteria stay empty: missing stays missing. */
export function testDefinitionFromTemplate(template: EfficacyTestTemplate, code: string, now: string): TestDefinition {
  return {
    schemaVersion: "1.1",
    code,
    name: template.name,
    category: template.category,
    description: `${template.description} Template ${template.code}. Acceptance criteria must be entered from the standard before use.`,
    methodReference: template.methodReference,
    resultType: template.resultType,
    replicatesRequired: 1,
    timePoint: template.timePoint,
    requiredEquipment: [],
    requiredAttachment: true,
    applicableProductFamilies: [],
    applicableProductSkus: [],
    testCapability: "general",
    criticalTestFlag: false,
    verificationStatus: "not_verified",
    active: true,
    createdAt: now,
    updatedAt: now,
  };
}
