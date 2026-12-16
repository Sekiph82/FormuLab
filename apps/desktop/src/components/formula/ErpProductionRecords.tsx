/**
 * ECO-03.016 — what the ERP published about a formula release (contract 1.7.0): its decision on the imported
 * draft recipe, with any QA pilot waiver, and its approved pilot batch results. Shown as the ERP's records:
 * a pilot result is production evidence, not a FormuLab laboratory result, and nothing here changes the
 * release, the version or its approval. A measurement the ERP did not take is not shown, never as zero.
 */
import { useTranslation } from "react-i18next";
import type { ErpRelease } from "@/lib/serverClient";

type Erp = NonNullable<ErpRelease["erp"]>;

export function ErpProductionRecords({ erp }: { erp: Erp }) {
  const { t } = useTranslation("session");
  const d = erp.decision?.data;
  if (!d && erp.pilotResults.length === 0) return null;
  return (
    <div className="mt-2 space-y-1 border-t border-border-faint pt-1 text-[11px]" data-testid="erp-production-records">
      <p className="text-muted">{t("erpRelease.fromErp")}</p>
      {d && (
        <p>
          <span className={d.status === "rejected" ? "font-medium text-danger" : "font-medium text-text"}>{t(`erpRelease.decision.${d.status}`)}</span>
          {d.decided_at && <span className="text-muted"> · {d.decided_at.slice(0, 16).replace("T", " ")}</span>}
          {d.reason && <span className="text-muted"> · {d.reason}</span>}
          {d.pilot_waiver && (
            <span className="block text-warning">{t("erpRelease.pilotWaiver", { name: d.pilot_waiver.name ?? d.pilot_waiver.by, reason: d.pilot_waiver.reason })}</span>
          )}
        </p>
      )}
      {erp.pilotResults.map(({ recordId, data: p }) => {
        const flagged = p.verdict === "failed" || (p.verdict === "passed_with_deviations" && !d?.pilot_waiver);
        return (
          <div key={recordId} className={flagged ? "rounded border border-danger/40 px-2 py-1" : "rounded border border-border-faint px-2 py-1"}>
            <p className="text-text">
              {t("erpRelease.pilot", { order: p.production_order_no, batch: p.batch_no ?? "—" })} ·{" "}
              <span className={p.verdict === "failed" ? "font-medium text-danger" : "font-medium"}>{t(`erpRelease.verdict.${p.verdict}`)}</span>
            </p>
            <p className="text-muted">
              {t("erpRelease.pilotQuantities", { actual: `${p.actual.value} ${p.actual.unit}`, planned: `${p.planned.value} ${p.planned.unit}`, yield: p.yield_pct })}
              {p.scrap && ` · ${t("erpRelease.scrap", { qty: `${p.scrap.value} ${p.scrap.unit}` })}${p.scrap_reason ? ` (${p.scrap_reason})` : ""}`}
            </p>
            {p.measurements.length > 0 && (
              <ul className="mt-0.5">
                {p.measurements.map((m) => (
                  <li key={m.attribute} className={m.in_spec === false ? "text-danger" : "text-muted"}>
                    {m.attribute}: {m.value}
                    {m.unit ? ` ${m.unit}` : ""}
                    {(m.spec_min || m.spec_max) && ` (${m.spec_min ?? "…"} – ${m.spec_max ?? "…"})`}
                    {m.in_spec === false && ` · ${t("erpRelease.outOfSpec")}`}
                  </li>
                ))}
              </ul>
            )}
            <p className="text-muted">{t("erpRelease.pilotApprovedBy", { name: p.approver.name, role: p.approver.role, at: p.approved_at.slice(0, 16).replace("T", " ") })}</p>
          </div>
        );
      })}
    </div>
  );
}
