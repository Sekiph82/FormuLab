import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  buildGhsIngredients,
  buildSdsDraft,
  can,
  classifyFormulationGhs,
  incompleteSdsSections,
  newId,
  type FormulationLine,
  type GhsClassificationReview,
  type MaterialHazardRecord,
  type RawMaterial,
  type SdsDraft,
  type SdsReview,
} from "@formulab/shared";
import { listRecords, upsertRecords } from "@/lib/masterdata";
import { useTrustedActor } from "@/lib/currentActor";
import { saveTextWithFeedback } from "@/lib/download";

function sdsText(doc: SdsDraft, approved?: SdsReview): string {
  const head = approved
    ? `Safety Data Sheet — ${doc.productName} (version ${doc.versionId})\nApproved by ${approved.reviewerName} (${approved.reviewerRole}) at ${approved.reviewedAt}; digest ${approved.documentDigest}\n`
    : `DRAFT — NOT APPROVED\n`;
  return head + doc.sections.map((s) => `\n## ${s.number}. ${s.title}\n\n${s.text.trim() || "(empty)"}\n`).join("");
}

/**
 * ECO-01.012: finished-product SDS draft. FormuLab fills identity, classification, banded
 * composition and revision facts; a qualified person writes the remaining sections and approves.
 */
export function SdsDraftCard({
  formulationId,
  productName,
  versionId,
  lines,
  materials,
  unsavedChanges = false,
}: {
  formulationId: string;
  productName: string;
  versionId?: string;
  lines: FormulationLine[];
  materials: RawMaterial[];
  unsavedChanges?: boolean;
}) {
  const { t } = useTranslation("session");
  const actor = useTrustedActor();
  const [hazards, setHazards] = useState<MaterialHazardRecord[]>([]);
  const [ghsReviews, setGhsReviews] = useState<GhsClassificationReview[]>([]);
  const [reviews, setReviews] = useState<SdsReview[]>([]);
  const [edits, setEdits] = useState<Record<number, string>>({});
  const [justification, setJustification] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [h, g, r] = await Promise.all([listRecords("material_hazard_records"), listRecords("ghs_classification_reviews"), listRecords("sds_reviews")]);
    setHazards(h);
    setGhsReviews(g.filter((x) => x.formulationId === formulationId));
    setReviews(r.filter((x) => x.formulationId === formulationId));
  }, [formulationId]);
  useEffect(() => {
    void load().catch(() => {});
  }, [load]);

  const approvedGhs = ghsReviews.filter((r) => r.versionId === versionId && r.decision === "approved").slice(-1)[0];
  const draft = useMemo(() => {
    const base = buildSdsDraft({
      formulationId, versionId: versionId ?? "unsaved", productName,
      ingredients: buildGhsIngredients(lines, materials).ingredients, materials, hazards,
      ghs: classifyFormulationGhs(lines, materials, hazards), ghsReviewId: approvedGhs?.id, now: new Date().toISOString().slice(0, 10),
    });
    return { ...base, sections: base.sections.map((s) => ({ ...s, text: edits[s.number] ?? s.text })) };
  }, [formulationId, versionId, productName, lines, materials, hazards, approvedGhs?.id, edits]);

  const missing = incompleteSdsSections(draft);
  const canDecide = Boolean(actor && can(actor.role, "regulatory", "approve"));
  const blocked = !versionId ? "needVersion" : unsavedChanges ? "unsaved" : !canDecide ? "roleRequired" : null;

  const decide = async (decision: "approved" | "rejected") => {
    if (blocked || !versionId || !justification.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await upsertRecords("sds_reviews", [
        { schemaVersion: "1.0", id: newId("sds"), formulationId, versionId, ghsReviewId: approvedGhs?.id, document: { ...draft }, decision, justification: justification.trim() },
      ]);
      setJustification("");
      await load();
    } catch (cause) {
      setError(String(cause instanceof Error ? cause.message : cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <details className="mb-4 rounded-card border border-border px-3 py-2.5" data-testid="sds-draft">
      <summary className="cursor-pointer text-[12px] font-medium text-text">{t("safety.sds.title")}</summary>
      <p className="mt-1 text-[11px] text-warn">{t("safety.sds.draftNotice")}</p>
      <div className="mt-2 space-y-3">
        {draft.sections.map((s) => (
          <label key={s.number} className="block">
            <span className="block text-[11px] font-medium text-text">{s.number}. {s.title}</span>
            <span className="block text-[11px] text-muted">{t("safety.sds.guidance", { guidance: s.guidance })}</span>
            <textarea
              value={s.text}
              onChange={(e) => setEdits((prev) => ({ ...prev, [s.number]: e.target.value }))}
              rows={Math.min(8, Math.max(2, s.text.split("\n").length + 1))}
              placeholder={t("safety.sds.empty")}
              className="mt-1 w-full rounded-input border border-border bg-surface px-2 py-1 font-mono text-[11px] text-text"
            />
          </label>
        ))}
      </div>

      <div className="mt-3 border-t border-border-faint pt-2">
        {missing.length > 0 && <p className="text-[11px] text-warn">{t("safety.sds.incomplete", { sections: missing.join(", ") })}</p>}
        {!approvedGhs && <p className="text-[11px] text-warn">{t("safety.sds.needGhs")}</p>}
        {blocked ? (
          <p className="text-[11px] text-muted">{t(`safety.ghs.${blocked}`)}</p>
        ) : (
          <div className="mt-1 space-y-2">
            <label className="block">
              <span className="mb-1 block text-[11px] text-muted">{t("safety.ghs.justification")}</span>
              <textarea value={justification} onChange={(e) => setJustification(e.target.value)} rows={2}
                className="w-full rounded-input border border-border bg-surface px-2 py-1 text-[12px] text-text" />
            </label>
            <div className="flex gap-2">
              <button type="button" disabled={busy || missing.length > 0 || !approvedGhs || !justification.trim()} onClick={() => void decide("approved")}
                className="rounded-input bg-accent px-3 py-1.5 text-xs font-medium text-accent-fg hover:opacity-90 disabled:opacity-40">
                {t("safety.sds.approve")}
              </button>
              <button type="button" disabled={busy || !justification.trim()} onClick={() => void decide("rejected")}
                className="rounded-input border border-border px-3 py-1.5 text-xs text-text hover:bg-surface-2 disabled:opacity-40">
                {t("safety.ghs.reject")}
              </button>
            </div>
          </div>
        )}
        {error && <p role="alert" className="mt-1 text-[11px] text-error">{error}</p>}
        {reviews.length > 0 && (
          <ul className="mt-2 space-y-0.5 text-[11px] text-muted">
            {reviews.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2">
                {t("safety.ghs.decided", { decision: r.decision, version: r.versionId, reviewer: r.reviewerName ?? "—", role: r.reviewerRole ?? "—", at: r.reviewedAt ?? "—" })}
                {r.decision === "approved" && (
                  <button type="button" className="text-accent hover:underline"
                    onClick={() => void saveTextWithFeedback(`SDS-${productName}-${r.versionId}.md`.replace(/[^\w.-]+/g, "_"), sdsText(r.document as unknown as SdsDraft, r), "text/markdown")}>
                    {t("safety.sds.export")}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}
