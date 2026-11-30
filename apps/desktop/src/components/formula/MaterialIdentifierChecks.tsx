import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { findInciCasInconsistencies, normalizeCasIdentifier, type MaterialIdentifierIssue, type RawMaterial } from "@formulab/shared";
import { isTauri, openExternal } from "@/lib/tauri";
import { pubchemLookupCas, type PubchemCompound } from "@/lib/pubchem";

/**
 * ECO-01.010: check-digit errors, library INCI/CAS review flags and an optional PubChem lookup for
 * the material being edited. Lookup results are reference only and are never copied into the record.
 */
export function MaterialIdentifierChecks({
  draft,
  library,
  errors,
}: {
  draft: RawMaterial;
  library: RawMaterial[];
  errors: MaterialIdentifierIssue[];
}) {
  const { t } = useTranslation("session");
  const flags = useMemo(() => findInciCasInconsistencies(draft, library), [draft, library]);
  const validCas = draft.casNumbers.flatMap((v) => {
    const r = normalizeCasIdentifier(v);
    return r.ok ? [r.normalizedValue] : [];
  });
  const [lookup, setLookup] = useState<{ cas: string; busy: boolean; results?: PubchemCompound[]; error?: string } | null>(null);

  const runLookup = async (cas: string) => {
    setLookup({ cas, busy: true });
    try {
      setLookup({ cas, busy: false, results: await pubchemLookupCas(cas) });
    } catch (cause) {
      setLookup({ cas, busy: false, error: String(cause instanceof Error ? cause.message : cause) });
    }
  };

  if (!errors.length && !flags.length && !(isTauri && validCas.length)) return null;

  return (
    <div className="space-y-1 text-[11px] sm:col-span-2 lg:col-span-3" data-testid="material-identifier-checks">
      {errors.map((e) =>
        e.kind === "invalid_cas" || e.kind === "invalid_ec" ? (
          <p key={`${e.kind}-${e.value}`} role="alert" className="text-error">
            {t(`materials.identifiers.${e.kind}`, { value: e.value, reason: t(`materials.identifiers.${e.error}`) })}
          </p>
        ) : null,
      )}
      {flags.map((f) =>
        f.kind === "inci_cas_mismatch" ? (
          <p key={`inci-${f.otherMaterialCode}`} className="text-warn">
            {t("materials.identifiers.inciCasMismatch", { inci: f.inciName, code: f.otherMaterialCode, cas: f.otherCasNumbers.join(", ") })}
          </p>
        ) : f.kind === "cas_inci_mismatch" ? (
          <p key={`cas-${f.otherMaterialCode}`} className="text-warn">
            {t("materials.identifiers.casInciMismatch", { cas: f.casNumber, code: f.otherMaterialCode, inci: f.otherInciName })}
          </p>
        ) : null,
      )}
      {isTauri && validCas.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-muted">
          <span>{t("materials.identifiers.lookupHint")}</span>
          {validCas.map((cas) => (
            <button
              key={cas}
              type="button"
              disabled={lookup?.busy}
              onClick={() => void runLookup(cas)}
              className="rounded-input border border-border px-2 py-0.5 text-[11px] text-text hover:bg-surface-2 disabled:opacity-40"
            >
              {t("materials.identifiers.lookup", { cas })}
            </button>
          ))}
        </div>
      )}
      {lookup && !lookup.busy && (
        <div className="rounded-input border border-border-faint px-2 py-1.5">
          {lookup.error ? (
            <p className="text-error">{lookup.error}</p>
          ) : lookup.results?.length ? (
            <ul className="space-y-0.5">
              {lookup.results.map((r) => (
                <li key={r.cid}>
                  <button type="button" onClick={() => void openExternal(r.url)} className="text-accent hover:underline">
                    {t("materials.identifiers.cid", { cid: r.cid })}
                  </button>{" "}
                  <span className="text-text">{[r.title, r.molecularFormula].filter(Boolean).join(" · ")}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted">{t("materials.identifiers.noResult", { cas: lookup.cas })}</p>
          )}
          <p className="mt-1 text-muted">{t("materials.identifiers.referenceOnly")}</p>
        </div>
      )}
    </div>
  );
}
