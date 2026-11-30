/**
 * ECO-01.011 — GHS/CLP mixture classification assistant (calculation method only).
 *
 * Deterministic: ingredient hazard data comes from `material_hazard_records` (one record per CAS
 * and H-statement, human-curated, with a verification status), and the mixture rules are the
 * CLP Annex I calculation rules: summation with generic or specific concentration limits for skin
 * and eye effects, single-ingredient limits for sensitisers, CMR and STOT, additivity for STOT SE 3,
 * M-factor summation for the aquatic environment and the ATE formula for acute oral toxicity.
 *
 * It never decides anything it cannot calculate: physical hazards, acute dermal/inhalation
 * toxicity and aspiration need data on the mixture itself and are reported as not assessed.
 * The result is always a draft; only a qualified person's review (`ghs_classification_reviews`)
 * can approve it, and the reviewer identity is stamped by the desktop backend.
 */
import Decimal from "decimal.js";
import { resolvedPercent } from "./formula";
import { normalizeCasIdentifier } from "../schemas/chemicalIdentifiers";
import type { FormulationLine } from "../schemas/formulation";
import type { RawMaterial } from "../schemas/materials";
import type { MaterialHazardRecord } from "../schemas/safety";

export const GHS_MIXTURE_ENGINE_VERSION = "formulab-ghs-mixture-v1";

export interface GhsIngredient {
  cas: string;
  /** Upper-bound concentration in the product, % w/w. */
  percent: string;
  lineIds: string[];
}

export interface GhsClassificationEntry {
  hazardClass: string;
  category: string;
  hCode: string;
  /** How the threshold was met, with the numbers used. */
  basis: string;
  contributors: string[];
}

export interface GhsMixtureResult {
  engineVersion: string;
  classifications: GhsClassificationEntry[];
  /** Supplemental statements (e.g. EUH208) and notes a reviewer must see. */
  supplemental: string[];
  pictograms: string[];
  signalWord?: "Danger" | "Warning";
  /** Hazard classes this method cannot calculate. */
  notAssessed: string[];
  /** Missing inputs; any gap means the classification is incomplete. */
  gaps: string[];
  /** Assumptions the calculation made, each visible to the reviewer. */
  assumptions: string[];
  /** Hazard records used that are not verified. */
  unverifiedInputs: string[];
  complete: boolean;
}

const D = (s: string | number) => new Decimal(s);
const casOf = (value: string) => {
  const r = normalizeCasIdentifier(value);
  return r.ok ? r.normalizedValue : undefined;
};
const fmt = (d: Decimal) => d.toDecimalPlaces(4).toString();

/** Formula lines to CAS-level ingredients, at upper-bound concentration. */
export function buildGhsIngredients(lines: FormulationLine[], materials: RawMaterial[]): { ingredients: GhsIngredient[]; gaps: string[]; assumptions: string[] } {
  const byCode = new Map(materials.map((m) => [m.code, m]));
  const byCas = new Map<string, GhsIngredient>();
  const gaps: string[] = [];
  const assumptions: string[] = [];
  for (const line of lines) {
    const pct = resolvedPercent(line, lines);
    if (pct.lte(0)) continue;
    const material = line.materialCode ? byCode.get(line.materialCode) : undefined;
    const cas = (material?.casNumbers ?? []).flatMap((v) => {
      const r = normalizeCasIdentifier(v);
      return r.ok ? [r.normalizedValue] : [];
    });
    if (!material || cas.length !== 1) {
      gaps.push(
        `${line.displayName} (${fmt(pct)}%): ${!material ? "no Material Master record" : cas.length === 0 ? "no valid CAS number" : `${cas.length} CAS numbers and no recorded composition`}; its hazards are not counted.`,
      );
      continue;
    }
    assumptions.push(`${line.displayName} counted as 100% CAS ${cas[0]} (composition not recorded; conservative).`);
    const prev = byCas.get(cas[0]);
    byCas.set(cas[0], {
      cas: cas[0],
      percent: prev ? D(prev.percent).plus(pct).toString() : pct.toString(),
      lineIds: [...(prev?.lineIds ?? []), line.id],
    });
  }
  return { ingredients: [...byCas.values()], gaps, assumptions };
}

/** H-code → hazard identity used by the rules below. Category letters come from the record. */
const H: Record<string, { cls: string; cat: string }> = {
  H314: { cls: "skin_corr", cat: "1" }, H315: { cls: "skin_irrit", cat: "2" },
  H318: { cls: "eye_dam", cat: "1" }, H319: { cls: "eye_irrit", cat: "2" },
  H317: { cls: "skin_sens", cat: "1" }, H334: { cls: "resp_sens", cat: "1" },
  H300: { cls: "acute_oral", cat: "2" }, H301: { cls: "acute_oral", cat: "3" }, H302: { cls: "acute_oral", cat: "4" },
  H350: { cls: "carc", cat: "1" }, H351: { cls: "carc", cat: "2" },
  H340: { cls: "muta", cat: "1" }, H341: { cls: "muta", cat: "2" },
  H360: { cls: "repr", cat: "1" }, H361: { cls: "repr", cat: "2" },
  H370: { cls: "stot_se", cat: "1" }, H371: { cls: "stot_se", cat: "2" },
  H372: { cls: "stot_re", cat: "1" }, H373: { cls: "stot_re", cat: "2" },
  H335: { cls: "stot_se3_resp", cat: "3" }, H336: { cls: "stot_se3_narc", cat: "3" },
  H304: { cls: "asp", cat: "1" },
  H400: { cls: "aq_acute", cat: "1" },
  H410: { cls: "aq_chronic", cat: "1" }, H411: { cls: "aq_chronic", cat: "2" }, H412: { cls: "aq_chronic", cat: "3" }, H413: { cls: "aq_chronic", cat: "4" },
};

/** CLP Table 3.1.2 converted acute toxicity point estimates (oral, mg/kg bw). */
const ORAL_ATE_BY_CATEGORY: Record<string, string> = { "1": "0.5", "2": "5", "3": "100", "4": "500" };

interface Datum {
  cas: string;
  c: Decimal;
  cls: string;
  cat: string;
  hCode: string;
  scl?: Decimal;
  m: Decimal;
  ate?: Decimal;
}

export function classifyGhsMixture(ingredients: GhsIngredient[], hazards: MaterialHazardRecord[]): GhsMixtureResult {
  const gaps: string[] = [];
  const unverifiedInputs: string[] = [];
  const data: Datum[] = [];
  for (const ing of ingredients) {
    for (const rec of hazards.filter((h) => casOf(h.casNumber) === ing.cas)) {
      const code = rec.statementCode?.trim().toUpperCase();
      if (!code) {
        gaps.push(`Hazard record ${rec.id} for CAS ${ing.cas} has no H-statement code and cannot be used.`);
        continue;
      }
      const id = H[code];
      if (!id) continue; // Physical or other hazards: reported under notAssessed.
      if (rec.verificationStatus !== "verified") unverifiedInputs.push(`${rec.id} (CAS ${ing.cas}, ${code}, ${rec.verificationStatus})`);
      const sub = rec.category?.trim().toUpperCase().match(/^(1A|1B|1C|1|2|3|4)$/)?.[1];
      const cat = id.cls === "acute_oral" && rec.category && /^[1-4]$/.test(rec.category.trim()) ? rec.category.trim() : sub && sub.startsWith(id.cat) ? sub : id.cat;
      data.push({
        cas: ing.cas,
        c: D(ing.percent),
        cls: id.cls,
        cat,
        hCode: code,
        scl: rec.thresholdPercent ? D(rec.thresholdPercent) : undefined,
        m: rec.mFactor ? D(rec.mFactor) : D(1),
        ate: rec.acuteToxicityEstimate ? D(rec.acuteToxicityEstimate) : undefined,
      });
    }
  }

  const out: GhsClassificationEntry[] = [];
  const supplemental: string[] = [];
  const of = (cls: string, cat?: (c: string) => boolean) => data.filter((d) => d.cls === cls && (!cat || cat(d.cat)));
  const sumOver = (rows: Datum[], limit: (d: Datum) => Decimal) => rows.reduce((s, d) => s.plus(d.c.dividedBy(limit(d))), D(0));
  const who = (rows: Datum[]) => [...new Set(rows.map((d) => `CAS ${d.cas} ${fmt(d.c)}% ${d.hCode}`))];
  const add = (hazardClass: string, category: string, hCode: string, basis: string, rows: Datum[]) =>
    out.push({ hazardClass, category, hCode, basis, contributors: who(rows) });

  // Skin corrosion / irritation (CLP 3.2.3.3.4, Table 3.2.3).
  const corr = of("skin_corr");
  const irrit = of("skin_irrit");
  const corrSum = sumOver(corr, (d) => d.scl ?? D(5));
  if (corrSum.gte(1)) {
    const cat = corr.some((d) => d.cat === "1A") ? "1A" : corr.every((d) => d.cat === "1C") ? "1C" : corr.some((d) => d.cat === "1B") ? "1B" : "1";
    add("Skin corrosion", cat, "H314", `Σ Ci/limit (Skin Corr 1, limit 5% or SCL) = ${fmt(corrSum)} ≥ 1`, corr);
  } else {
    const s = sumOver(corr, () => D(1)).plus(sumOver(irrit, (d) => d.scl ?? D(10)));
    if (s.gte(1)) add("Skin irritation", "2", "H315", `Σ Skin Corr 1/1% + Σ Skin Irrit 2/10% = ${fmt(s)} ≥ 1`, [...corr, ...irrit]);
  }

  // Serious eye damage / eye irritation (CLP Table 3.3.3). Skin Corr 1 counts as Eye Dam 1.
  const dam = [...corr, ...of("eye_dam")];
  const eyeIrrit = of("eye_irrit");
  const damSum = sumOver(dam, (d) => (d.cls === "eye_dam" && d.scl ? d.scl : D(3)));
  if (damSum.gte(1)) {
    add("Serious eye damage", "1", "H318", `Σ (Skin Corr 1 + Eye Dam 1) Ci/limit (3% or SCL) = ${fmt(damSum)} ≥ 1`, dam);
  } else {
    const s = sumOver(dam, () => D(1)).plus(sumOver(eyeIrrit, (d) => d.scl ?? D(10)));
    if (s.gte(1)) add("Eye irritation", "2", "H319", `Σ (Skin Corr 1 + Eye Dam 1)/1% + Σ Eye Irrit 2/10% = ${fmt(s)} ≥ 1`, [...dam, ...eyeIrrit]);
  }

  // Sensitisers: single ingredient at or above its limit (CLP Table 3.4.5); EUH208 at one tenth.
  for (const [cls, label, hCode] of [["skin_sens", "Skin sensitisation", "H317"], ["resp_sens", "Respiratory sensitisation", "H334"]] as const) {
    const rows = of(cls);
    const limit = (d: Datum) => d.scl ?? (d.cat === "1A" ? D("0.1") : D(1));
    const hit = rows.filter((d) => d.c.gte(limit(d)));
    if (hit.length) {
      add(label, hit.some((d) => d.cat === "1A") ? "1A" : hit.some((d) => d.cat === "1B") ? "1B" : "1", hCode, "An ingredient is at or above its concentration limit (0.1% for 1A, 1% for 1/1B, or SCL)", hit);
    } else {
      const low = rows.filter((d) => d.c.gte(limit(d).dividedBy(10)));
      if (low.length) supplemental.push(`EUH208: contains ${who(low).join(", ")}. May produce an allergic reaction.`);
    }
  }

  // CMR: single ingredient limits (CLP Tables 3.5.2, 3.6.2, 3.7.2).
  const cmr: Array<[string, string, string, string, string]> = [
    ["carc", "Carcinogenicity", "H350", "H351", "0.1|1"],
    ["muta", "Germ cell mutagenicity", "H340", "H341", "0.1|1"],
    ["repr", "Reproductive toxicity", "H360", "H361", "0.3|3"],
  ];
  for (const [cls, label, h1, h2, limits] of cmr) {
    const [l1, l2] = limits.split("|").map(D);
    const cat1 = of(cls, (c) => c.startsWith("1")).filter((d) => d.c.gte(d.scl ?? l1));
    if (cat1.length) {
      add(label, cat1.some((d) => d.cat === "1A") ? "1A" : cat1.some((d) => d.cat === "1B") ? "1B" : "1", h1, `An ingredient of category 1 is at or above ${fmt(l1)}% (or SCL)`, cat1);
      continue;
    }
    const cat2 = of(cls, (c) => c === "2").filter((d) => d.c.gte(d.scl ?? l2));
    if (cat2.length) add(label, "2", h2, `An ingredient of category 2 is at or above ${fmt(l2)}% (or SCL)`, cat2);
  }

  // STOT single and repeated exposure categories 1 and 2 (CLP Tables 3.8.3, 3.9.4).
  for (const [cls, label, h1, h2] of [["stot_se", "STOT single exposure", "H370", "H371"], ["stot_re", "STOT repeated exposure", "H372", "H373"]] as const) {
    const c1 = of(cls, (c) => c === "1");
    const c2 = of(cls, (c) => c === "2");
    const cat1 = c1.filter((d) => d.c.gte(d.scl ?? D(10)));
    if (cat1.length) add(label, "1", h1, "A category 1 ingredient is at or above 10% (or SCL)", cat1);
    else {
      const cat2 = [...c1.filter((d) => d.c.gte(1)), ...c2.filter((d) => d.c.gte(d.scl ?? D(10)))];
      if (cat2.length) add(label, "2", h2, "A category 1 ingredient at 1–10% or a category 2 ingredient at or above 10%", cat2);
    }
  }
  // STOT SE 3: additivity per effect, 20% (CLP 3.8.3.4.5).
  for (const [cls, hCode, label] of [["stot_se3_resp", "H335", "respiratory tract irritation"], ["stot_se3_narc", "H336", "narcotic effects"]] as const) {
    const rows = of(cls);
    const s = rows.reduce((t, d) => t.plus(d.c), D(0));
    if (s.gte(20)) add(`STOT single exposure (${label})`, "3", hCode, `Σ Ci = ${fmt(s)}% ≥ 20%`, rows);
  }

  // Aquatic environment (CLP Tables 4.1.1, 4.1.2), M-factors applied.
  const acute = of("aq_acute");
  const acuteSum = acute.reduce((s, d) => s.plus(d.c.times(d.m)), D(0));
  if (acuteSum.gte(25)) add("Hazardous to the aquatic environment, acute", "1", "H400", `Σ Acute 1 × M = ${fmt(acuteSum)}% ≥ 25%`, acute);
  const ch = (n: string) => of("aq_chronic", (c) => c === n);
  const ch1 = ch("1").reduce((s, d) => s.plus(d.c.times(d.m)), D(0));
  const ch2 = ch("2").reduce((s, d) => s.plus(d.c), D(0));
  const ch3 = ch("3").reduce((s, d) => s.plus(d.c), D(0));
  const ch4 = ch("4").reduce((s, d) => s.plus(d.c), D(0));
  const allChronic = of("aq_chronic");
  if (ch1.gte(25)) add("Hazardous to the aquatic environment, chronic", "1", "H410", `Σ Chronic 1 × M = ${fmt(ch1)}% ≥ 25%`, allChronic);
  else if (ch1.times(10).plus(ch2).gte(25)) add("Hazardous to the aquatic environment, chronic", "2", "H411", `10 × M × Chronic 1 + Chronic 2 = ${fmt(ch1.times(10).plus(ch2))}% ≥ 25%`, allChronic);
  else if (ch1.times(100).plus(ch2.times(10)).plus(ch3).gte(25)) add("Hazardous to the aquatic environment, chronic", "3", "H412", `100 × M × Chronic 1 + 10 × Chronic 2 + Chronic 3 = ${fmt(ch1.times(100).plus(ch2.times(10)).plus(ch3))}% ≥ 25%`, allChronic);
  else if (ch("1").reduce((s, d) => s.plus(d.c), D(0)).plus(ch2).plus(ch3).plus(ch4).gte(25)) add("Hazardous to the aquatic environment, chronic", "4", "H413", "Σ Chronic 1–4 ≥ 25%", allChronic);

  // Acute oral toxicity: 100 / ATEmix = Σ Ci / ATEi for relevant ingredients (≥ 1%) (CLP 3.1.3.6).
  const oral = of("acute_oral").filter((d) => d.c.gte(1));
  if (oral.length) {
    const terms = oral.map((d) => ({ d, ate: d.ate ?? D(ORAL_ATE_BY_CATEGORY[d.cat] ?? "500") }));
    const denom = terms.reduce((s, t) => s.plus(t.d.c.dividedBy(t.ate)), D(0));
    const ateMix = D(100).dividedBy(denom);
    const cat = ateMix.lte(5) ? "1" : ateMix.lte(50) ? "2" : ateMix.lte(300) ? "3" : ateMix.lte(2000) ? "4" : undefined;
    if (terms.some((t) => !t.d.ate)) supplemental.push("Acute oral: an ingredient without a point estimate used the CLP converted ATE for its category.");
    if (cat) add("Acute toxicity (oral)", cat, cat === "4" ? "H302" : cat === "3" ? "H301" : "H300", `ATEmix = 100 / Σ Ci/ATEi = ${fmt(ateMix)} mg/kg`, oral);
    supplemental.push("Acute oral: ingredients with no acute oral record are treated as not acutely toxic; confirm that data is genuinely absent rather than unrecorded.");
  }

  if (of("asp").reduce((s, d) => s.plus(d.c), D(0)).gte(10)) {
    gaps.push("Aspiration hazard (H304): Category 1 ingredients total 10% or more; the mixture's kinematic viscosity at 40 °C is needed to decide.");
  }

  const notAssessed = [
    "Physical hazards (flammability, oxidising, corrosive to metals and others): need test data on the mixture",
    "Acute toxicity (dermal, inhalation): not calculated by this assistant",
  ];

  // Label elements (CLP Annex I 1.2, precedence rules of Article 26).
  const has = (re: RegExp) => out.some((e) => re.test(`${e.hCode}:${e.category}`));
  const pict = new Set<string>();
  if (has(/^H314|^H318/)) pict.add("GHS05");
  if (has(/^H30[01]/)) pict.add("GHS06");
  if (has(/^H3(34|40|41|50|51|60|61|70|71|72|73)|^H304/)) pict.add("GHS08");
  if (has(/^H41[01]|^H400/)) pict.add("GHS09");
  const irritOnly = out.filter((e) => /^H31[59]|^H317|^H302|^H33[56]/.test(e.hCode));
  if (irritOnly.length) pict.add("GHS07");
  if (pict.has("GHS06")) pict.delete("GHS07");
  if (pict.has("GHS05") && irritOnly.every((e) => /^H31[59]/.test(e.hCode))) pict.delete("GHS07");
  const danger = has(/^H314|^H318|^H30[01]|^H334|^H3(40|50|60|70|72):|^H304/) || out.some((e) => ["H340", "H350", "H360", "H370", "H372"].includes(e.hCode));
  const signalWord = out.length === 0 ? undefined : danger ? "Danger" : "Warning";

  return {
    engineVersion: GHS_MIXTURE_ENGINE_VERSION,
    classifications: out,
    supplemental,
    pictograms: [...pict].sort(),
    signalWord,
    notAssessed,
    gaps,
    assumptions: [],
    unverifiedInputs: [...new Set(unverifiedInputs)],
    complete: gaps.length === 0,
  };
}

/** Lines + library to a draft result, with ingredient gaps and assumptions carried through. */
export function classifyFormulationGhs(lines: FormulationLine[], materials: RawMaterial[], hazards: MaterialHazardRecord[]): GhsMixtureResult {
  const built = buildGhsIngredients(lines, materials);
  const result = classifyGhsMixture(built.ingredients, hazards);
  const gaps = [...built.gaps, ...result.gaps];
  return { ...result, gaps, assumptions: built.assumptions, complete: gaps.length === 0 };
}
