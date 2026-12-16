/**
 * ECO-03.017 — send a finished, reviewed stability study to the ERP (contract 1.7.0
 * `formula_release.stability_result`), keyed by the release of the study's saved version.
 *
 * Only reviewed results go; the count left out is shown before sending. The person sending attests the
 * review and states the conclusion and any shelf life; FormuLab never derives a shelf life. The ERP stores
 * the study with the release and never changes the release or its shelf life by itself.
 */
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Send } from "lucide-react";
import {
  buildStabilityErpResult,
  SEED_STABILITY_CONDITIONS,
  SEED_STABILITY_TIME_POINTS,
  type StabilityFailure,
  type StabilityResult,
  type StabilityStudy,
} from "@formulab/shared";
import { serverClientErpCommands, serverClientQueueErpCommand, serverClientReleases, serverClientStatus, type ErpCommandRecord, type ErpRelease } from "@/lib/serverClient";
import { isTauri } from "@/lib/tauri";

export function StabilityErpCard({ study, results, failures }: { study: StabilityStudy; results: StabilityResult[]; failures: StabilityFailure[] }) {
  const { t } = useTranslation("session");
  const [reviewer, setReviewer] = useState<{ user_id: string; display_name: string; role?: string } | null | undefined>();
  const [releases, setReleases] = useState<ErpRelease[]>([]);
  const [sent, setSent] = useState<ErpCommandRecord | undefined>();
  const [conclusion, setConclusion] = useState("");
  const [shelfLife, setShelfLife] = useState("");
  const [justification, setJustification] = useState("");
  const [issues, setIssues] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const refresh = async () => {
    const s = await serverClientStatus();
    if (!s.signedIn || !s.user) return setReviewer(null);
    const u = s.user;
    setReviewer(u.idpSubject ? { user_id: u.idpSubject, display_name: u.displayName, role: u.role } : null);
    setReleases((await serverClientReleases(study.projectId)).records ?? []);
    const cmds = (await serverClientErpCommands()).records ?? [];
    setSent(cmds.find((c) => c.type === "formula_release.stability_result" && c.payload?.study_id === study.id));
  };
  useEffect(() => {
    if (isTauri) refresh().catch(() => setReviewer(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [study.id]);

  const release = releases.find((r) => r.versionId === study.sourceFormulaVersionId && r.state !== "refused" && r.state !== "revoked");
  const input = (rev: { user_id: string; display_name: string; role?: string }) => ({
    study,
    conditions: SEED_STABILITY_CONDITIONS,
    timePoints: SEED_STABILITY_TIME_POINTS,
    results,
    failures,
    releaseId: release?.releaseId,
    reviewer: rev,
    conclusion,
    shelfLifeDays: shelfLife.trim() ? Number(shelfLife) : undefined,
    shelfLifeJustification: justification,
  });
  const preview = useMemo(
    () => (reviewer ? buildStabilityErpResult(input(reviewer)) : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [reviewer, release?.releaseId, results, failures, study, conclusion, shelfLife, justification],
  );

  if (!isTauri || reviewer === undefined) return null;
  const send = async () => {
    if (!reviewer) return;
    const built = buildStabilityErpResult(input(reviewer));
    if (!built.ok) return setIssues(built.issues);
    setBusy(true);
    setIssues([]);
    try {
      await serverClientQueueErpCommand(built.command);
      await refresh();
    } catch (e) {
      setIssues([String(e instanceof Error ? e.message : e)]);
    } finally {
      setBusy(false);
    }
  };
  const field = "w-full rounded border border-border bg-surface px-2 py-1 text-[11px] text-text";
  return (
    <section aria-label={t("stability.erp.title")} className="mb-3 rounded border border-border px-3 py-2 text-[11px]">
      <h3 className="mb-1 flex items-center gap-1.5 text-[12px] font-medium text-text">
        <Send size={12} aria-hidden /> {t("stability.erp.title")}
      </h3>
      {reviewer === null ? (
        <p className="text-muted">{t("stability.erp.signIn")}</p>
      ) : sent ? (
        <p role="status" className={sent.state === "rejected" ? "text-error" : "text-text"}>
          {t(`stability.erp.state.${sent.state}`)}
          {sent.state === "rejected" && sent.lastError ? ` · ${sent.lastError}` : ""}
        </p>
      ) : (
        <>
          <p className="text-muted">{t("stability.erp.hint")}</p>
          {preview && <p className="text-muted">{t("stability.erp.counts", { sent: preview.ok ? preview.sentResults : 0, leftOut: preview.leftOut })}</p>}
          <label className="mt-1 block">
            <span className="text-muted">{t("stability.erp.conclusion")}</span>
            <textarea className={field} rows={2} maxLength={4000} value={conclusion} onChange={(e) => setConclusion(e.target.value)} />
          </label>
          <div className="mt-1 flex gap-2">
            <label className="w-32">
              <span className="text-muted">{t("stability.erp.shelfLifeDays")}</span>
              <input className={field} inputMode="numeric" value={shelfLife} onChange={(e) => setShelfLife(e.target.value)} />
            </label>
            <label className="flex-1">
              <span className="text-muted">{t("stability.erp.justification")}</span>
              <input className={field} maxLength={4000} value={justification} onChange={(e) => setJustification(e.target.value)} />
            </label>
          </div>
          {(issues.length > 0 || (preview && !preview.ok)) && (
            <ul role="alert" className="mt-1 list-disc pl-4 text-error">
              {(issues.length ? issues : preview && !preview.ok ? preview.issues : []).map((i) => <li key={i}>{i}</li>)}
            </ul>
          )}
          <button type="button" disabled={busy || !preview?.ok} onClick={() => void send()} className="mt-1 rounded bg-accent px-2 py-1 text-white disabled:opacity-50">
            {t("stability.erp.send")}
          </button>
        </>
      )}
    </section>
  );
}
