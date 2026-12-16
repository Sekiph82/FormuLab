/**
 * ECO-03.018 — the ERP's quality records, read-only (contract 1.7.0): supplier certificates of analysis per
 * lot (`coa_result`) and finished-product release specifications (`product_release_spec`). They are the
 * ERP's and the supplier's statements: shown as received, never edited here, and not FormuLab measurements.
 * A value the ERP did not send is not shown, never as zero.
 */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ErpProjection } from "@formulab/shared";
import { serverClientReadErp } from "@/lib/serverClient";

type Row = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" && v !== "" ? v : undefined);
const range = (min: unknown, max: unknown) => (str(min) || str(max) ? ` (${str(min) ?? "…"} – ${str(max) ?? "…"})` : "");

export function ErpQualityRecords() {
  const { t } = useTranslation("session");
  const [coas, setCoas] = useState<ErpProjection[]>([]);
  const [specs, setSpecs] = useState<ErpProjection[]>([]);
  const [lots, setLots] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    const read = (e: string) => serverClientReadErp<ErpProjection[]>(e).then((r) => (Array.isArray(r?.records) ? r.records : []), () => [] as ErpProjection[]);
    void Promise.all([read("coa_result"), read("product_release_spec"), read("lot")]).then(([c, s, l]) => {
      setCoas(c);
      setSpecs(s.filter((x) => x.data));
      setLots(new Map(l.map((x) => [x.recordId, str(x.data?.lot_number) ?? x.recordId])));
    });
  }, []);
  if (coas.length === 0 && specs.length === 0) return null;
  const templates = new Map<string, ErpProjection[]>();
  for (const s of specs) {
    const k = str(s.data?.template_name) ?? str(s.data?.template_id) ?? "—";
    templates.set(k, [...(templates.get(k) ?? []), s]);
  }
  return (
    <div className="mt-4 space-y-3 text-[11px]">
      {coas.length > 0 && (
        <section aria-label={t("erpQuality.coaTitle")}>
          <h3 className="mb-1 text-[12px] font-medium text-text">{t("erpQuality.coaTitle")}</h3>
          <p className="mb-1 text-muted">{t("erpQuality.coaNote")}</p>
          {coas.map(({ recordId, data }) => {
            const d = (data ?? {}) as Row;
            const results = Array.isArray(d.results) ? (d.results as Row[]) : [];
            return (
              <div key={recordId} className="mb-1 rounded border border-border-faint px-2 py-1">
                <p className="text-text">
                  {t("erpQuality.coaHeader", { coa: str(d.coa_number) ?? "—", lot: lots.get(str(d.lot_id) ?? "") ?? str(d.lot_id) ?? "—" })}
                </p>
                <p className="text-muted">
                  {[str(d.issued_date) && t("erpQuality.issued", { date: d.issued_date }), str(d.retest_date) && t("erpQuality.retest", { date: d.retest_date }), str(d.expiry_date) && t("erpQuality.expiry", { date: d.expiry_date })].filter(Boolean).join(" · ")}
                </p>
                <ul>
                  {results.map((r, i) => (
                    <li key={`${str(r.attribute)}-${i}`} className={r.in_spec === false ? "text-error" : "text-muted"}>
                      {str(r.attribute)}: {str(r.value) ?? "—"}
                      {str(r.unit) ? ` ${str(r.unit)}` : ""}
                      {range(r.spec_min, r.spec_max)}
                      {r.in_spec === false ? ` · ${t("erpQuality.outOfSpec")}` : ""}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </section>
      )}
      {specs.length > 0 && (
        <section aria-label={t("erpQuality.specTitle")}>
          <h3 className="mb-1 text-[12px] font-medium text-text">{t("erpQuality.specTitle")}</h3>
          {[...templates].map(([name, lines]) => (
            <div key={name} className="mb-1 rounded border border-border-faint px-2 py-1">
              <p className="text-text">{name}</p>
              <ul>
                {lines
                  .map((l) => (l.data ?? {}) as Row)
                  .sort((a, b) => Number(a.display_order ?? 0) - Number(b.display_order ?? 0))
                  .map((l, i) => (
                    <li key={`${str(l.attribute)}-${i}`} className="text-muted">
                      {str(l.attribute)}
                      {l.is_critical === true ? ` · ${t("erpQuality.critical")}` : ""}:{" "}
                      {[str(l.target) ? t("erpQuality.target", { value: l.target }) : undefined, str(l.unit)].filter(Boolean).join(" ")}
                      {range(l.min, l.max)}
                      {str(l.method) || str(l.method_reference) ? ` · ${[str(l.method), str(l.method_reference)].filter(Boolean).join(", ")}` : ""}
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
