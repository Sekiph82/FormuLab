import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  can,
  classifyFormulationGhs,
  newId,
  type FormulationLine,
  type GhsClassificationReview,
  type MaterialHazardRecord,
  type RawMaterial,
} from "@formulab/shared";
import { listRecords, upsertRecords } from "@/lib/masterdata";
import { useTrustedActor } from "@/lib/currentActor";

/**
 * ECO-01.011: draft GHS mixture classification by the CLP calculation method, and the qualified
 * person's decision on it. The draft never becomes a classification on its own: only a review by a
 * role the policy matrix lets approve regulatory work, stamped by the backend, records one.
 */
export function GhsClassificationCard({
  formulationId,
  versionId,
  lines,
  materials,
  unsavedChanges = false,
}: {
  formulationId: string;
  versionId?: string;
  lines: FormulationLine[];
  materials: RawMaterial[];
  unsavedChanges?: boolean;
}) {
  const { t } = useTranslation("session");
  const actor = useTrustedActor();
  const [hazards, setHazards] = useState<MaterialHazardRecord[]>([]);
  const [reviews, setReviews] = useState<GhsClassificationReview[]>([]);
  const [justification, setJustification] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [h, r] = await Promise.all([listRecords("material_hazard_records"), listRecords("ghs_classification_reviews")]);
    setHazards(h);
    setReviews(r.filter((x) => x.formulationId === formulationId));
  }, [formulationId]);
  useEffect(() => {
    void load().catch(() => {});
  }, [load]);

  const result = useMemo(() => classifyFormulationGhs(lines, materials, hazards), [lines, materials, hazards]);
  const canDecide = Boolean(actor && can(actor.role, "regulatory", "approve"));
  const blocked = !versionId ? "needVersion" : unsavedChanges ? "unsaved" : !canDecide ? "roleRequired" : null;

  const decide = async (decision: "approved" | "rejected") => {
    if (blocked || !versionId || !justification.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await upsertRecords("ghs_classification_reviews", [
        { schemaVersion: "1.0", id: newId("ghs"), formulationId, versionId, classification: { ...result }, decision, justification: justification.trim() },
      ]);
      setJustification("");
      await load();
    } catch (cause) {
      setError(String(cause instanceof Error ? cause.message : cause));
    } finally {
      setBusy(false);
    }
  };

  const list = (key: "supplemental" | "gaps" | "assumptions" | "unverified" | "notAssessed", items: string[]) =>
    items.length > 0 && (
      <div className="mt-2">
        <p className="text-[11px] font-medium text-muted">{t(`safety.ghs.${key}`)}</p>
        <ul className="ml-4 list-disc text-[11px] text-text">
          {items.map((x) => <li key={x}>{x}</li>)}
        </ul>
      </div>
    );

  return (
    <section className="mb-4 rounded-card border border-border px-3 py-2.5" data-testid="ghs-classification">
      <h3 className="text-[12px] font-medium text-text">{t("safety.ghs.title")}</h3>
      <p className="mt-0.5 text-[11px] text-warn">{t("safety.ghs.draftNotice")}</p>

      {result.classifications.length === 0 ? (
        <p className="mt-2 text-[11px] text-muted">{t("safety.ghs.none")}</p>
      ) : (
        <table className="mt-2 w-full text-left text-[11px]">
          <tbody>
            {result.classifications.map((c) => (
              <tr key={`${c.hCode}-${c.category}`} className="border-t border-border-faint align-top">
                <td className="py-1 pr-2 font-medium text-text">{c.hCode}</td>
                <td className="py-1 pr-2 text-text">{c.hazardClass} {c.category}</td>
                <td className="py-1 pr-2 text-muted">{c.basis}<br />{c.contributors.join("; ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {result.signalWord && (
        <p className="mt-2 text-[11px] text-text">
          {t("safety.ghs.label", { signalWord: result.signalWord, pictograms: result.pictograms.join(", ") })}
        </p>
      )}
      {list("supplemental", result.supplemental)}
      {list("gaps", result.gaps)}
      {list("assumptions", result.assumptions)}
      {list("unverified", result.unverifiedInputs)}
      {list("notAssessed", result.notAssessed)}

      <div className="mt-3 border-t border-border-faint pt-2">
        {blocked ? (
          <p className="text-[11px] text-muted">{t(`safety.ghs.${blocked}`)}</p>
        ) : (
          <div className="space-y-2">
            <label className="block">
              <span className="mb-1 block text-[11px] text-muted">{t("safety.ghs.justification")}</span>
              <textarea
                value={justification}
                onChange={(e) => setJustification(e.target.value)}
                rows={2}
                className="w-full rounded-input border border-border bg-surface px-2 py-1 text-[12px] text-text"
              />
            </label>
            {!result.complete && <p className="text-[11px] text-warn">{t("safety.ghs.incomplete")}</p>}
            <div className="flex gap-2">
              <button type="button" disabled={busy || !result.complete || !justification.trim()} onClick={() => void decide("approved")}
                className="rounded-input bg-accent px-3 py-1.5 text-xs font-medium text-accent-fg hover:opacity-90 disabled:opacity-40">
                {t("safety.ghs.approve")}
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
              <li key={r.id}>
                {t("safety.ghs.decided", { decision: r.decision, version: r.versionId, reviewer: r.reviewerName ?? "—", role: r.reviewerRole ?? "—", at: r.reviewedAt ?? "—" })}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
