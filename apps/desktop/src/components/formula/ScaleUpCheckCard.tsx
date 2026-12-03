import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { checkScaleUp, SCALE_UP_LINE_FIXTURES, type ProcessParameter } from "@formulab/shared";
import { listRecords } from "@/lib/masterdata";

/** ECO-01.018: check a version's recorded process against a production line's equipment limits. */
export function ScaleUpCheckCard({ formulaCode, formulaVersion }: { formulaCode: string; formulaVersion?: number }) {
  const { t } = useTranslation("session");
  const [steps, setSteps] = useState<ProcessParameter[]>([]);
  const [lineCode, setLineCode] = useState(SCALE_UP_LINE_FIXTURES[0].code);
  const [batchKg, setBatchKg] = useState("");
  const [density, setDensity] = useState("");

  useEffect(() => {
    void listRecords("process_parameters")
      .then((rows) => setSteps((rows as unknown as ProcessParameter[]).filter((r) => r.formulaCode === formulaCode && (formulaVersion === undefined || r.formulaVersion === formulaVersion))))
      .catch(() => {});
  }, [formulaCode, formulaVersion]);

  const line = SCALE_UP_LINE_FIXTURES.find((l) => l.code === lineCode) ?? SCALE_UP_LINE_FIXTURES[0];
  const result = useMemo(
    () => (/^\d+(\.\d+)?$/.test(batchKg) && Number(batchKg) > 0 ? checkScaleUp({ batchKg, densityKgPerL: /^\d+(\.\d+)?$/.test(density) ? density : undefined, steps, line }) : undefined),
    [batchKg, density, steps, line],
  );
  const field = "rounded-input border border-border bg-surface px-2 py-1 text-[12px] text-text";
  const tone = { blocking: "text-error", warning: "text-warn", gap: "text-muted" } as const;

  return (
    <section className="mx-4 mb-4 rounded-card border border-border px-3 py-2.5" data-testid="scale-up-check">
      <h3 className="text-[12px] font-medium text-text">{t("scaleUp.title")}</h3>
      <p className="text-[11px] text-warn">{t("scaleUp.fixtureNotice")}</p>
      <div className="mt-2 flex flex-wrap items-end gap-3 text-[11px] text-muted">
        <label className="flex flex-col gap-1">{t("scaleUp.line")}
          <select value={lineCode} onChange={(e) => setLineCode(e.target.value)} className={field}>
            {SCALE_UP_LINE_FIXTURES.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1">{t("scaleUp.batchKg")}<input value={batchKg} inputMode="decimal" onChange={(e) => setBatchKg(e.target.value.trim())} className={`${field} w-28`} /></label>
        <label className="flex flex-col gap-1">{t("scaleUp.density")}<input value={density} inputMode="decimal" onChange={(e) => setDensity(e.target.value.trim())} className={`${field} w-28`} /></label>
      </div>
      {result && (
        <div className="mt-2 text-[11px]">
          {result.batchVolumeL && <p className="text-text">{t("scaleUp.volume", { volume: result.batchVolumeL })}</p>}
          <ul className="mt-1 space-y-0.5">
            {result.findings.map((f, i) => (
              <li key={i} className={tone[f.severity]}>{t(`scaleUp.severity.${f.severity}`)}: {f.message}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
