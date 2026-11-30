import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { checkFragranceCompliance, type FormulationLine, type FragranceDeclaration, type RawMaterial } from "@formulab/shared";
import { listRecords } from "@/lib/masterdata";

/** ECO-01.013: allergen labelling and IFRA use levels from verified supplier declarations. */
export function FragranceComplianceCard({ lines, materials }: { lines: FormulationLine[]; materials: RawMaterial[] }) {
  const { t } = useTranslation("session");
  const [declarations, setDeclarations] = useState<FragranceDeclaration[]>([]);
  const [productType, setProductType] = useState<"" | "leave_on" | "rinse_off">("");
  const [ifraCategory, setIfraCategory] = useState("");
  useEffect(() => {
    void listRecords("fragrance_declarations").then(setDeclarations).catch(() => {});
  }, []);

  const fragranceMaterialCodes = useMemo(() => materials.filter((m) => m.functions.includes("fragrance")).map((m) => m.code), [materials]);
  const used = lines.some((l) => l.materialCode && fragranceMaterialCodes.includes(l.materialCode));
  const result = useMemo(
    () => checkFragranceCompliance({ lines, fragranceMaterialCodes, declarations, productType: productType || undefined, ifraCategory: ifraCategory.trim().toUpperCase() || undefined }),
    [lines, fragranceMaterialCodes, declarations, productType, ifraCategory],
  );
  if (!used) return null;

  const select = "rounded-input border border-border bg-surface px-2 py-1 text-[12px] text-text";
  return (
    <section className="mb-4 rounded-card border border-border px-3 py-2.5" data-testid="fragrance-compliance">
      <h3 className="text-[12px] font-medium text-text">{t("safety.fragrance.title")}</h3>
      <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-muted">
        <label className="flex items-center gap-1">{t("safety.fragrance.productType")}
          <select value={productType} onChange={(e) => setProductType(e.target.value as typeof productType)} className={select}>
            <option value="">—</option>
            <option value="rinse_off">{t("safety.fragrance.rinseOff")}</option>
            <option value="leave_on">{t("safety.fragrance.leaveOn")}</option>
          </select>
        </label>
        <label className="flex items-center gap-1">{t("safety.fragrance.ifraCategory")}
          <input value={ifraCategory} onChange={(e) => setIfraCategory(e.target.value)} className={`${select} w-16`} />
        </label>
      </div>
      {result.ifraExceedances.map((x) => <p key={x} role="alert" className="mt-2 text-[11px] text-error">{x}</p>)}
      {result.allergens.length > 0 && (
        <table className="mt-2 w-full text-left text-[11px]">
          <tbody>
            {result.allergens.map((a) => (
              <tr key={`${a.name}-${a.casNumber ?? ""}`} className="border-t border-border-faint">
                <td className="py-1 pr-2 text-text">{a.name}</td>
                <td className="py-1 pr-2 text-muted">{a.casNumber ?? "—"}</td>
                <td className="py-1 pr-2 text-text">{a.productPercent}%</td>
                <td className={a.labelRequired ? "py-1 text-warn" : "py-1 text-muted"}>{a.labelRequired ? t("safety.fragrance.labelRequired") : t("safety.fragrance.belowThreshold")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {result.thresholdPercent && <p className="mt-1 text-[11px] text-muted">{t("safety.fragrance.threshold", { percent: result.thresholdPercent, source: result.thresholdSource })}</p>}
      {result.gaps.length > 0 && (
        <ul className="mt-2 ml-4 list-disc text-[11px] text-warn">{result.gaps.map((g) => <li key={g}>{g}</li>)}</ul>
      )}
      <p className="mt-2 text-[11px] text-muted">{t("safety.fragrance.rights")}</p>
    </section>
  );
}
