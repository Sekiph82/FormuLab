/**
 * ECO-03.017 — send a finished, reviewed stability study to the ERP (contract 1.7.0
 * `formula_release.stability_result`), keyed by the release of the study's saved version.
 *
 * Only reviewed results go; the count left out is shown before sending. The person sending attests the
 * review and states the conclusion and any shelf life; FormuLab never derives a shelf life. The ERP stores
 * the study with the release and never changes the release or its shelf life by itself.
 *
 * Contract 1.8.0: once the ERP recorded the study, a changed study (a revised result, another conclusion
 * or shelf life) goes out as a correction under a new study id that supersedes the newest recorded one.
 * A refused send is sent again under the same ids.
 */
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Send } from "lucide-react";
import {
  buildStabilityErpResult,
  nextStabilitySend,
  sameStudyContent,
  SEED_STABILITY_CONDITIONS,
  SEED_STABILITY_TIME_POINTS,
  type StabilityFailure,
  type StabilityResult,
  type StabilitySendPlan,
  type StabilityStudy,
} from "@formulab/shared";
import { serverClientErpCommands, serverClientQueueErpCommand, serverClientReleases, serverClientStatus, type ErpRelease } from "@/lib/serverClient";
import { isTauri } from "@/lib/tauri";

export function StabilityErpCard({ study, results, failures }: { study: StabilityStudy; results: StabilityResult[]; failures: StabilityFailure[] }) {
  const { t } = useTranslation("session");
  const [reviewer, setReviewer] = useState<{ user_id: string; display_name: string; role?: string } | null | undefined>();
  const [releases, setReleases] = useState<ErpRelease[]>([]);
  const [plan, setPlan] = useState<StabilitySendPlan | undefined>();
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
    const cmds = ((await serverClientErpCommands()).records ?? []).filter((c) => c.type === "formula_release.stability_result");
    const next = nextStabilitySend(study.id, cmds);
    setPlan(next);
    // A correction or a resend starts from what was last sent; the person changes what is different.
    const last = next.kind === "first" ? undefined : next.last.payload;
    if (last) {
      setConclusion((v) => v || (typeof last.conclusion === "string" ? last.conclusion : ""));
      setShelfLife((v) => v || (typeof last.shelf_life_days === "number" ? String(last.shelf_life_days) : ""));
      setJustification((v) => v || (typeof last.shelf_life_justification === "string" ? last.shelf_life_justification : ""));
    }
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
    ...(plan && plan.kind !== "in_flight" ? { send: plan.send } : {}),
  });
  const preview = useMemo(
    () => (reviewer ? buildStabilityErpResult(input(reviewer)) : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [reviewer, release?.releaseId, results, failures, study, conclusion, shelfLife, justification, plan],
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
  const last = plan && plan.kind !== "first" ? plan.last : undefined;
  const unchanged = plan?.kind === "recorded" && preview?.ok === true && sameStudyContent(plan.last.payload, preview.command.payload as Record<string, unknown>);
  const form = (
    <>
      <p className="text-muted">{plan?.kind === "recorded" ? t("stability.erp.correctionHint", { study: plan.send.supersedesStudyId }) : t("stability.erp.hint")}</p>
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
      {unchanged ? (
        <p className="mt-1 text-muted">{t("stability.erp.noChanges")}</p>
      ) : (
        <button type="button" disabled={busy || !preview?.ok} onClick={() => void send()} className="mt-1 rounded bg-accent px-2 py-1 text-white disabled:opacity-50">
          {t(plan?.kind === "recorded" ? "stability.erp.sendCorrection" : plan?.kind === "retry" ? "stability.erp.sendAgain" : "stability.erp.send")}
        </button>
      )}
    </>
  );
  return (
    <section aria-label={t("stability.erp.title")} className="mb-3 rounded border border-border px-3 py-2 text-[11px]">
      <h3 className="mb-1 flex items-center gap-1.5 text-[12px] font-medium text-text">
        <Send size={12} aria-hidden /> {t("stability.erp.title")}
      </h3>
      {reviewer === null ? (
        <p className="text-muted">{t("stability.erp.signIn")}</p>
      ) : (
        <>
          {last && (
            <p role="status" className={last.state === "rejected" ? "text-error" : "text-text"}>
              {t(`stability.erp.state.${last.state as "queued" | "applied" | "pending_approval" | "rejected"}`)}
              {typeof last.payload?.study_id === "string" ? ` · ${t("stability.erp.studyId", { id: last.payload.study_id })}` : ""}
              {last.state === "rejected" && last.lastError ? ` · ${last.lastError}` : ""}
            </p>
          )}
          {plan?.kind !== "in_flight" && form}
        </>
      )}
    </section>
  );
}
