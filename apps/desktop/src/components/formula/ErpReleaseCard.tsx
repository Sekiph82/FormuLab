/**
 * ECO-03.011 — release a production-approved version to the ERP from the Approval workspace.
 *
 * A version qualifies when its latest local approval record grants `production_approved`. Releasing
 * publishes the version and that approval to FormuLab Server (which re-checks the signed-in person's
 * production-approval authority and records them as approver of record) and sends the release package;
 * the ERP imports it as a draft recipe that still needs its own production approval.
 */
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Send } from "lucide-react";
import type { ApprovalRecord, Formulation, FormulationVersion } from "@formulab/shared";
import { listApprovalRecords } from "@/lib/formulations";
import { serverClientReleaseFormula, serverClientReleases, serverClientStatus, type ErpRelease } from "@/lib/serverClient";
import { ErpProductionRecords } from "./ErpProductionRecords";
import { isTauri } from "@/lib/tauri";

/** The latest decision per version counts; only a granted production approval can be released. */
export function releasableApprovals(versions: FormulationVersion[], records: ApprovalRecord[]) {
  return versions.flatMap((v) => {
    const latest = records.filter((r) => r.versionId === v.id).sort((a, b) => b.approvedAt.localeCompare(a.approvedAt))[0];
    return latest && latest.status === "production_approved" && (latest.decision ?? "approved") === "approved" ? [{ version: v, approval: latest }] : [];
  });
}

export function ErpReleaseCard({ formulation, versions }: { formulation: Formulation; versions: FormulationVersion[] }) {
  const { t } = useTranslation("session");
  const [signedIn, setSignedIn] = useState<boolean | undefined>();
  const [records, setRecords] = useState<ApprovalRecord[]>([]);
  const [releases, setReleases] = useState<ErpRelease[]>([]);
  const [source, setSource] = useState<"server" | "cache">("server");
  const [busy, setBusy] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();

  const load = useCallback(async () => {
    if (!isTauri) return;
    try {
      const s = await serverClientStatus();
      setSignedIn(s.signedIn);
      setRecords(await listApprovalRecords(formulation.id));
      if (s.signedIn) {
        const r = await serverClientReleases(formulation.id);
        setReleases(r.records);
        setSource(r.source);
      }
    } catch (e) {
      setError(String(e instanceof Error ? e.message : e));
    }
  }, [formulation.id]);
  useEffect(() => {
    void load();
  }, [load]);

  if (!isTauri) return null;
  const candidates = releasableApprovals(versions, records);
  const release = async (version: FormulationVersion, approval: ApprovalRecord) => {
    setBusy(version.id);
    setError(undefined);
    try {
      await serverClientReleaseFormula({ id: formulation.id, code: formulation.code, name: formulation.name }, version, approval);
    } catch (e) {
      setError(String(e instanceof Error ? e.message : e));
    }
    setBusy(undefined);
    await load();
  };

  return (
    <section className="border-t border-border px-6 py-4" aria-label={t("erpRelease.title")}>
      <h3 className="mb-1 flex items-center gap-2 text-[13px] font-semibold">
        <Send className="h-4 w-4" aria-hidden /> {t("erpRelease.title")}
      </h3>
      <p className="mb-3 text-[12px] text-muted">{t("erpRelease.hint")}</p>
      {signedIn === false && <p className="text-[12px] text-muted">{t("erpRelease.signIn")}</p>}
      {signedIn && candidates.length === 0 && <p className="text-[12px] text-muted">{t("erpRelease.none")}</p>}
      {signedIn && source === "cache" && <p className="text-[12px] text-warning">{t("erpRelease.offline")}</p>}
      {error && <p role="alert" className="mb-2 text-[12px] text-danger">{error}</p>}
      {signedIn && candidates.length > 0 && (
        <ul className="space-y-2">
          {candidates.map(({ version, approval }) => {
            const rel = releases.find((r) => r.versionId === version.id);
            return (
              <li key={version.id} className="rounded border border-border px-3 py-2 text-[12px]">
                <div className="flex items-center justify-between gap-3">
                  <span>
                    {t("erpRelease.version", { number: version.versionNumber })} · {t("erpRelease.approvedAt", { at: approval.approvedAt.slice(0, 10) })}
                  </span>
                  {rel ? (
                    <span data-testid={`release-state-${version.id}`} className="font-medium">{t(`erpRelease.state.${rel.state}`)}</span>
                  ) : (
                    <button type="button" className="rounded bg-accent px-2 py-1 text-white disabled:opacity-50" disabled={busy !== undefined} onClick={() => void release(version, approval)}>
                      {busy === version.id ? t("erpRelease.sending") : t("erpRelease.release")}
                    </button>
                  )}
                </div>
                {rel && (
                  <div className="mt-1 text-muted">
                    {t("erpRelease.releaseId", { id: rel.releaseId })} · {t("erpRelease.digest", { digest: rel.releaseSha256.slice(0, 16) })}
                    {rel.events.length > 0 && <div>{rel.events.map((e) => `${e.at.slice(0, 19).replace("T", " ")} ${e.event}`).join(" → ")}</div>}
                  </div>
                )}
                {rel?.erp && <ErpProductionRecords erp={rel.erp} />}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
