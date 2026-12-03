/**
 * ECO-01.019 — regulatory change records and their impact.
 *
 * A change (an amendment, a new restriction, a reclassification) is recorded once with its source,
 * the rules it affects and the substances (CAS) it concerns. FormuLab then flags every affected rule
 * and every formulation version that either used an affected rule in its approval snapshot or contains
 * an affected substance. A flag stays open until a person records a re-verification for that subject;
 * nothing is cleared automatically. FormuLab does not interpret the legal text.
 */
import { z } from "zod";
import { REGULATORY_JURISDICTIONS, type RegulatoryRule } from "../schemas/regulatory";
import { normalizeCasIdentifier } from "../schemas/chemicalIdentifiers";
import type { ApprovalRecord, FormulationVersion } from "../schemas/formulation";
import type { RawMaterial } from "../schemas/materials";

export const regulatoryChangeSchema = z.object({
  schemaVersion: z.literal("1.0"),
  id: z.string().min(1),
  jurisdiction: z.enum(REGULATORY_JURISDICTIONS),
  title: z.string().min(1),
  /** Gazette notice, regulation number or official URL — required: a change without a source is not recorded. */
  sourceReference: z.string().min(1),
  publishedAt: z.string().min(1),
  effectiveAt: z.string().optional(),
  summary: z.string().optional(),
  affectedRuleIds: z.array(z.string()).default([]),
  affectedCasNumbers: z.array(z.string()).default([]),
  recordedBy: z.string().optional(),
  recordedAt: z.string().optional(),
});
export type RegulatoryChange = z.infer<typeof regulatoryChangeSchema>;

export const regulatoryReverificationSchema = z.object({
  schemaVersion: z.literal("1.0"),
  id: z.string().min(1),
  changeId: z.string().min(1),
  subjectType: z.enum(["rule", "formulation_version"]),
  subjectId: z.string().min(1),
  outcome: z.enum(["still_compliant", "action_required"]),
  notes: z.string().min(1),
  verifiedBy: z.string().optional(),
  verifiedRole: z.string().optional(),
  verifiedAt: z.string().optional(),
});
export type RegulatoryReverification = z.infer<typeof regulatoryReverificationSchema>;

export interface ChangeImpact {
  change: RegulatoryChange;
  rules: Array<{ ruleId: string; code: string; reverification?: RegulatoryReverification }>;
  versions: Array<{ formulationId: string; versionId: string; reasons: string[]; reverification?: RegulatoryReverification }>;
  /** Subjects still waiting for a person's re-verification. */
  openCount: number;
}

const cas = (v: string) => {
  const r = normalizeCasIdentifier(v);
  return r.ok ? r.normalizedValue : undefined;
};

export function assessRegulatoryChange(
  change: RegulatoryChange,
  ctx: { rules: RegulatoryRule[]; versions: FormulationVersion[]; materials: RawMaterial[]; approvals: ApprovalRecord[]; reverifications: RegulatoryReverification[] },
): ChangeImpact {
  const done = (type: RegulatoryReverification["subjectType"], id: string) =>
    ctx.reverifications.filter((r) => r.changeId === change.id && r.subjectType === type && r.subjectId === id).sort((a, b) => (a.verifiedAt ?? "").localeCompare(b.verifiedAt ?? "")).pop();
  const rules = change.affectedRuleIds.map((ruleId) => ({
    ruleId,
    code: ctx.rules.find((r) => r.id === ruleId)?.code ?? ruleId,
    reverification: done("rule", ruleId),
  }));
  const affectedCas = new Set(change.affectedCasNumbers.map(cas).filter((x): x is string => Boolean(x)));
  const casByMaterial = new Map(ctx.materials.map((m) => [m.code, m.casNumbers.map(cas).filter((x): x is string => Boolean(x))]));

  const versions = ctx.versions.flatMap((v) => {
    const reasons: string[] = [];
    const usedRules = ctx.approvals
      .filter((a) => a.versionId === v.id && a.decision === "approved")
      .flatMap((a) => a.regulatorySnapshot?.perJurisdiction.flatMap((j) => j.ruleVersionSnapshot) ?? []);
    for (const ruleId of change.affectedRuleIds) {
      const used = usedRules.find((r) => r.ruleId === ruleId);
      if (used) reasons.push(`Approved against rule ${used.ruleCode} v${used.version}.`);
    }
    for (const line of v.lines) {
      const hit = (line.materialCode ? casByMaterial.get(line.materialCode) ?? [] : []).filter((c) => affectedCas.has(c));
      for (const c of hit) reasons.push(`Contains CAS ${c} (${line.displayName}).`);
    }
    return reasons.length ? [{ formulationId: v.formulationId, versionId: v.id, reasons: [...new Set(reasons)], reverification: done("formulation_version", v.id) }] : [];
  });
  return { change, rules, versions, openCount: [...rules, ...versions].filter((s) => !s.reverification).length };
}
