/**
 * ECO-03.006 — FormuLab specialist services the ERP (or another company system) may call with a
 * service token: a company IdP client-credentials token for audience formulab-server, holding the
 * scope `formulab.<service>` for each service. Calculations run as FormuLab Server jobs (results are
 * versioned with engine identity and digests); the read services return FormuLab-owned records.
 * Nothing here approves, verifies or changes a record: services compute and read only.
 */
export type SpecialistService =
  | { name: string; scope: string; kind: "job"; jobKind: string; description: string }
  | { name: string; scope: string; kind: "read"; collections: readonly string[]; description: string };

export const SPECIALIST_SERVICES: readonly SpecialistService[] = [
  { name: "optimization", scope: "formulab.optimization", kind: "job", jobKind: "optimize.advanced", description: "Solve a formulation problem (cost, constraints, targets) with the advanced optimizer." },
  { name: "safety", scope: "formulab.safety", kind: "job", jobKind: "check.ghs", description: "Calculate a mixture's GHS classification from its lines and ingredient hazard records (a calculation for a reviewer, not a classification decision)." },
  { name: "compatibility", scope: "formulab.compatibility", kind: "job", jobKind: "check.compatibility", description: "Evaluate compatibility rules against a formula." },
  { name: "substitution", scope: "formulab.substitution", kind: "job", jobKind: "rank.substitution", description: "Score and rank candidate materials against a target material." },
  { name: "research", scope: "formulab.research", kind: "job", jobKind: "discover.formulation", description: "Literature and reference-formulation discovery for a product brief." },
  { name: "scale_up", scope: "formulab.scale_up", kind: "job", jobKind: "check.scale_up", description: "Check process steps against a production line's equipment." },
  { name: "search", scope: "formulab.search", kind: "read", collections: ["materials", "reference_formulations", "suppliers"], description: "Search FormuLab materials, reference formulations and suppliers by text." },
  { name: "laboratory", scope: "formulab.laboratory", kind: "read", collections: ["laboratory_trials", "test_results", "test_definitions", "laboratory_test_methods"], description: "Read laboratory trials and measured test results." },
  { name: "stability", scope: "formulab.stability", kind: "read", collections: ["stability_studies", "stability_samples", "stability_results", "stability_failures"], description: "Read stability studies and results." },
  { name: "regulatory", scope: "formulab.regulatory", kind: "read", collections: ["regulatory_reviews", "regulatory_rules", "regulatory_changes", "regulatory_reverifications"], description: "Read regulatory reviews, rules and change re-verifications." },
];

export const specialistService = (name: string) => SPECIALIST_SERVICES.find((s) => s.name === name);
