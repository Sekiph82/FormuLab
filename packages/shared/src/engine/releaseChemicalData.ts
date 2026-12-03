/**
 * ECO-03.005 — FormuLab-owned chemical data that travels to the ERP with a formula release (contract v1:
 * the approved SDS as a release artifact of kind "sds"; approval in `formula_release.approval`).
 *
 * `selectReleasableSds` picks the SDS that may go out with a version: approved by a person, for exactly
 * that version, with the approved GHS classification review it was written from.
 * `hazardSummary` is the summary the ERP lead listed for storage, EHS, transport and labels (a v2 / 1.x
 * candidate, not sent in v1). Every field is read from the approved reviews; a field the approved texts
 * do not state is left out, never guessed (FormuLab does not determine transport classification).
 */
export interface ReviewRecord {
  id: string;
  formulationId: string;
  versionId: string;
  decision: "approved" | "rejected";
  reviewerName?: string;
  reviewerRole?: string;
  reviewedAt?: string;
}
export interface GhsReviewRecord extends ReviewRecord {
  classification: Record<string, unknown>;
  classificationDigest?: string;
}
export interface SdsReviewRecord extends ReviewRecord {
  ghsReviewId?: string;
  document: Record<string, unknown>;
  documentDigest?: string;
}

export type SdsSelection = { ok: true; sds: SdsReviewRecord; ghs: GhsReviewRecord } | { ok: false; reason: string };

const latest = <T extends ReviewRecord>(rows: T[]) => [...rows].sort((a, b) => (b.reviewedAt ?? "").localeCompare(a.reviewedAt ?? ""))[0];

const SHA256 = /^[0-9a-f]{64}$/;

export function selectReleasableSds(versionId: string, sdsReviews: SdsReviewRecord[], ghsReviews: GhsReviewRecord[]): SdsSelection {
  const forVersion = sdsReviews.filter((s) => s.versionId === versionId);
  if (!forVersion.length) return { ok: false, reason: "This version has no reviewed SDS." };
  // The latest decision counts: a later rejection withdraws an earlier approval.
  const sds = latest(forVersion);
  if (sds.decision !== "approved") return { ok: false, reason: "The latest SDS review of this version is not an approval." };
  // Records reach the server as stored JSON; a digest must be a real SHA-256, not merely present.
  if (!SHA256.test(String(sds.documentDigest ?? ""))) return { ok: false, reason: "The approved SDS has no document digest." };
  const ghs = ghsReviews.find((g) => g.id === sds.ghsReviewId);
  if (!ghs || ghs.versionId !== versionId || ghs.decision !== "approved" || (ghs.classificationDigest !== undefined && !SHA256.test(String(ghs.classificationDigest)))) {
    return { ok: false, reason: "The SDS is not linked to an approved GHS classification review of this version." };
  }
  return { ok: true, sds, ghs };
}

interface Section {
  number: number;
  text: string;
}
const sectionText = (doc: Record<string, unknown>, n: number) =>
  ((doc.sections as Section[] | undefined) ?? []).find((s) => s.number === n)?.text ?? "";
const unique = (xs: string[]) => [...new Set(xs)];

export interface HazardSummary {
  pictograms?: string[];
  h_statements?: string[];
  p_statements?: string[];
  signal_word?: "Danger" | "Warning" | "none";
  un_number?: string;
  transport_hazard_class?: string;
  packing_group?: "I" | "II" | "III";
  flash_point?: string;
  sds_revision_date?: string;
  sds_language?: string;
  decided_by: { display_name?: string; role?: string };
  evidence: Array<{ kind: "ghs_classification_review" | "sds_review"; id: string; digest?: string }>;
}

export function hazardSummary(ghs: GhsReviewRecord, sds: SdsReviewRecord): HazardSummary {
  const c = ghs.classification as { pictograms?: string[]; signalWord?: string; classifications?: Array<{ hCode?: string }>; supplemental?: string[] };
  const s2 = sectionText(sds.document, 2);
  const s9 = sectionText(sds.document, 9);
  const s14 = sectionText(sds.document, 14);
  const pictograms = unique((c.pictograms ?? []).map((p) => /^GHS0[1-9]/.exec(p)?.[0]).filter((p): p is string => Boolean(p)));
  const h = unique([...(c.classifications ?? []).map((x) => x.hCode ?? ""), ...(c.supplemental ?? []).map((x) => /^EUH\d{3}/.exec(x)?.[0] ?? "")].filter(Boolean));
  const p = unique(s2.match(/\bP\d{3}(?:\s*\+\s*P\d{3})*/g)?.map((x) => x.replace(/\s+/g, "")) ?? []);
  const signal = c.signalWord === "Danger" || c.signalWord === "Warning" ? c.signalWord : pictograms.length || h.length ? undefined : "none";
  const un = /\bUN\s?(\d{4})\b/i.exec(s14)?.[1];
  const cls = /\b(?:transport\s+hazard\s+)?class(?:es)?\s*[:\-]?\s*([1-9](?:\.[1-9])?)\b/i.exec(s14)?.[1];
  const pg = /\bpacking\s+group\s*[:\-]?\s*(I{1,3})\b/i.exec(s14)?.[1] as HazardSummary["packing_group"] | undefined;
  const fp = /flash\s*point\s*[:\-]?\s*([<>≥≤]?\s*-?\d+(?:[.,]\d+)?\s*°\s*C)/i.exec(s9)?.[1]?.replace(/\s+/g, " ");
  const lang = typeof sds.document.language === "string" ? sds.document.language : undefined;
  const out: HazardSummary = {
    decided_by: { display_name: sds.reviewerName, role: sds.reviewerRole },
    evidence: [
      { kind: "ghs_classification_review", id: ghs.id, digest: ghs.classificationDigest },
      { kind: "sds_review", id: sds.id, digest: sds.documentDigest },
    ],
  };
  if (pictograms.length) out.pictograms = pictograms;
  if (h.length) out.h_statements = h;
  if (p.length) out.p_statements = p;
  if (signal) out.signal_word = signal;
  if (un) out.un_number = `UN${un}`;
  if (cls) out.transport_hazard_class = cls;
  if (pg) out.packing_group = pg;
  if (fp) out.flash_point = fp;
  if (sds.reviewedAt) out.sds_revision_date = sds.reviewedAt.slice(0, 10);
  if (lang) out.sds_language = lang;
  return out;
}
