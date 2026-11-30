import { useState } from "react";
import { useTranslation } from "react-i18next";
import { PATENT_EVIDENCE_NOTICE, type PatentHit } from "@formulab/shared";
import { searchPatents } from "@/lib/patents";
import { openExternal } from "@/lib/tauri";

/**
 * ECO-01.014: search the public Europe PMC patent index and add a hit to this dossier as unverified
 * `patent_reference` evidence. Only the typed text leaves the computer; no legal conclusion is drawn.
 */
export function PatentSearchCard({ onAdd, addedIds }: { onAdd: (hit: PatentHit, query: string) => Promise<void>; addedIds: string[] }) {
  const { t } = useTranslation("session");
  const [query, setQuery] = useState("");
  const [searched, setSearched] = useState("");
  const [hits, setHits] = useState<PatentHit[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      setHits(await searchPatents(query));
      setSearched(query.trim());
    } catch (cause) {
      setError(String(cause instanceof Error ? cause.message : cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <details className="mb-3 rounded-card border border-border p-2.5" data-testid="patent-search">
      <summary className="cursor-pointer text-[11px] font-medium text-text">{t("dossier.patents.title")}</summary>
      <p className="mt-1 text-[11px] text-muted">{t("dossier.patents.privacy")}</p>
      <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); void run(); }}>
        <input value={query} onChange={(e) => setQuery(e.target.value)} maxLength={200} aria-label={t("dossier.patents.query")} placeholder={t("dossier.patents.query")}
          className="flex-1 rounded-input border border-border bg-surface px-2 py-1 text-[12px] text-text" />
        <button type="submit" disabled={busy || !query.trim()} className="rounded-input border border-border px-3 py-1 text-[11px] text-text hover:bg-surface-2 disabled:opacity-40">
          {t("dossier.patents.search")}
        </button>
      </form>
      {error && <p role="alert" className="mt-1 text-[11px] text-error">{error}</p>}
      {hits && hits.length === 0 && <p className="mt-2 text-[11px] text-muted">{t("dossier.patents.none")}</p>}
      {hits && hits.length > 0 && (
        <ul className="mt-2 space-y-1 text-[11px]">
          {hits.map((h) => (
            <li key={h.id} className="flex flex-wrap items-baseline gap-2">
              <button type="button" className="font-mono text-accent hover:underline" onClick={() => void openExternal(h.url)}>{h.id}</button>
              <span className="text-text">{h.title}</span>
              <span className="text-muted">{[h.inventors, h.publicationDate].filter(Boolean).join(" · ")}</span>
              <button type="button" disabled={addedIds.includes(h.id)} onClick={() => void onAdd(h, searched)}
                className="rounded-input border border-border px-2 py-0.5 text-[11px] text-text hover:bg-surface-2 disabled:opacity-40">
                {addedIds.includes(h.id) ? t("dossier.patents.added") : t("dossier.patents.add")}
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-[11px] text-warn">{PATENT_EVIDENCE_NOTICE}</p>
    </details>
  );
}
