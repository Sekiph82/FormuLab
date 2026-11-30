import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { can, newId, type FragranceDeclaration } from "@formulab/shared";
import { listRecords, upsertRecords } from "@/lib/masterdata";
import { useTrustedActor } from "@/lib/currentActor";

const NUMBER = /^\d+(\.\d+)?$/;

/** "9=1.5" per line → { "9": "1.5" }; returns the first bad line instead when one does not parse. */
export function parseIfraLevels(text: string): Record<string, string> | { bad: string } {
  const out: Record<string, string> = {};
  for (const raw of text.split("\n").map((l) => l.trim()).filter(Boolean)) {
    const [cat, pct] = raw.split("=").map((p) => p.trim());
    if (!cat || !pct || !NUMBER.test(pct)) return { bad: raw };
    out[cat.toUpperCase()] = pct;
  }
  return out;
}

/** "Limonene; 5989-27-5; 2" per line (CAS optional). */
export function parseAllergens(text: string): FragranceDeclaration["allergens"] | { bad: string } {
  const out: FragranceDeclaration["allergens"] = [];
  for (const raw of text.split("\n").map((l) => l.trim()).filter(Boolean)) {
    const parts = raw.split(";").map((p) => p.trim());
    const [name, cas, pct] = parts.length === 2 ? [parts[0], "", parts[1]] : parts;
    if (!name || !pct || !NUMBER.test(pct)) return { bad: raw };
    out.push({ name, casNumber: cas || undefined, percentInFragrance: pct });
  }
  return out;
}

/**
 * ECO-01.013: the fragrance supplier's allergen and IFRA certificate figures for one perfume
 * compound, typed from the supplier's document. Saved unverified; a person with raw-material verify
 * rights confirms it against the document before any formula check uses it.
 */
export function FragranceDeclarationsPanel({ materialCode }: { materialCode: string }) {
  const { t } = useTranslation("session");
  const actor = useTrustedActor();
  const [rows, setRows] = useState<FragranceDeclaration[]>([]);
  const [documentReference, setDocumentReference] = useState("");
  const [issuedAt, setIssuedAt] = useState("");
  const [ifraAmendment, setIfraAmendment] = useState("");
  const [levels, setLevels] = useState("");
  const [allergens, setAllergens] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setRows((await listRecords("fragrance_declarations")).filter((d) => d.materialCode === materialCode));
  }, [materialCode]);
  useEffect(() => {
    void load().catch(() => {});
  }, [load]);

  const save = async (record: FragranceDeclaration) => {
    setError(null);
    try {
      await upsertRecords("fragrance_declarations", [record]);
      await load();
    } catch (cause) {
      setError(String(cause instanceof Error ? cause.message : cause));
    }
  };

  const add = async () => {
    const parsedLevels = parseIfraLevels(levels);
    const parsedAllergens = parseAllergens(allergens);
    if ("bad" in parsedLevels || "bad" in parsedAllergens) {
      setError(t("materials.fragrance.badLine", { line: ("bad" in parsedLevels ? parsedLevels : (parsedAllergens as { bad: string })).bad }));
      return;
    }
    await save({
      schemaVersion: "1.0", id: newId("fd"), materialCode, documentReference: documentReference.trim(), issuedAt,
      ifraAmendment: ifraAmendment.trim() || undefined, ifraMaxUsePercent: parsedLevels, allergens: parsedAllergens,
      rightsBasis: "supplier_document", verificationStatus: "not_verified",
    });
    setDocumentReference("");
    setLevels("");
    setAllergens("");
  };

  const canVerify = Boolean(actor && can(actor.role, "rawMaterials", "verify"));
  const input = "w-full rounded-input border border-border bg-surface px-2 py-1 text-[12px] text-text";

  return (
    <section className="mt-4 rounded-card border border-border px-3 py-2.5" data-testid="fragrance-declarations">
      <h3 className="text-[12px] font-medium text-text">{t("materials.fragrance.title")}</h3>
      <p className="text-[11px] text-muted">{t("materials.fragrance.hint")}</p>
      <ul className="mt-2 space-y-1 text-[11px]">
        {rows.map((d) => (
          <li key={d.id} className="flex flex-wrap items-center gap-2">
            <span className="text-text">{d.documentReference} · {d.issuedAt}</span>
            <span className="text-muted">
              {t("materials.fragrance.summary", { categories: Object.keys(d.ifraMaxUsePercent).length, allergens: d.allergens.length })}
            </span>
            <span className={d.verificationStatus === "verified" ? "text-ok" : "text-warn"}>
              {d.verificationStatus === "verified" ? t("materials.fragrance.verified", { by: d.verifiedBy ?? "—" }) : t("materials.fragrance.unverified")}
            </span>
            {d.verificationStatus !== "verified" && canVerify && (
              <button type="button" className="text-accent hover:underline" onClick={() => void save({ ...d, id: newId("fd"), verificationStatus: "verified" })}>
                {t("materials.fragrance.verify")}
              </button>
            )}
          </li>
        ))}
      </ul>
      <div className="mt-2 grid gap-2 sm:grid-cols-3">
        <label className="block text-[11px] text-muted">{t("materials.fragrance.document")}<input value={documentReference} onChange={(e) => setDocumentReference(e.target.value)} className={input} /></label>
        <label className="block text-[11px] text-muted">{t("materials.fragrance.issuedAt")}<input type="date" value={issuedAt} onChange={(e) => setIssuedAt(e.target.value)} className={input} /></label>
        <label className="block text-[11px] text-muted">{t("materials.fragrance.amendment")}<input value={ifraAmendment} onChange={(e) => setIfraAmendment(e.target.value)} className={input} /></label>
        <label className="block text-[11px] text-muted sm:col-span-1">{t("materials.fragrance.levels")}<textarea rows={3} value={levels} onChange={(e) => setLevels(e.target.value)} placeholder="9=1.5" className={input} /></label>
        <label className="block text-[11px] text-muted sm:col-span-2">{t("materials.fragrance.allergens")}<textarea rows={3} value={allergens} onChange={(e) => setAllergens(e.target.value)} placeholder="Limonene; 5989-27-5; 2" className={input} /></label>
      </div>
      <button type="button" disabled={!documentReference.trim() || !issuedAt} onClick={() => void add()}
        className="mt-2 rounded-input border border-border px-3 py-1.5 text-xs text-text hover:bg-surface-2 disabled:opacity-40">
        {t("materials.fragrance.add")}
      </button>
      {error && <p role="alert" className="mt-1 text-[11px] text-error">{error}</p>}
    </section>
  );
}
