import { useTranslation } from "react-i18next";
import type { SupplierDocumentAcquisition } from "@formulab/shared";

export type SummaryKind = "FORMULATION" | "SDS" | "TDS";

/**
 * Counts per document type for the most recent upload and for everything so far. One upload is one
 * import job: its files share the selection time (`sourceFileSelection.selectedAt`); a document
 * without a file selection is its own upload at `acquiredAt`. `documents` must be every acquisition,
 * so "last upload" means the same upload on every screen.
 */
export function uploadSummary(documents: SupplierDocumentAcquisition[], kinds: readonly SummaryKind[]) {
  const uploadOf = (d: SupplierDocumentAcquisition) => d.sourceFileSelection?.selectedAt ?? d.acquiredAt;
  const lastAt = documents.map(uploadOf).sort().pop() ?? "";
  const last = Object.fromEntries(kinds.map((k) => [k, 0])) as Record<SummaryKind, number>;
  const total = { ...last };
  for (const d of documents) {
    if (!(kinds as readonly string[]).includes(d.documentType)) continue;
    const kind = d.documentType as SummaryKind;
    total[kind] += 1;
    if (uploadOf(d) === lastAt) last[kind] += 1;
  }
  return { lastAt, last, total };
}

export function UploadSummaryTable({ documents, kinds }: { documents: SupplierDocumentAcquisition[]; kinds: readonly SummaryKind[] }) {
  const { t } = useTranslation("session");
  const summary = uploadSummary(documents, kinds);
  const k = "dataExchange.connectors.acquiredDocuments.summary";
  return (
    <table data-testid="upload-summary" className="mb-3 w-full max-w-xl border border-border-faint text-[11px]">
      <thead className="text-left text-muted">
        <tr>
          <th className="px-3 py-1.5 font-medium">{t(`${k}.type`)}</th>
          <th className="px-3 py-1.5 text-right font-medium">{t(`${k}.last`, { date: summary.lastAt.slice(0, 10) })}</th>
          <th className="px-3 py-1.5 text-right font-medium">{t(`${k}.total`)}</th>
        </tr>
      </thead>
      <tbody>
        {kinds.map((kind) => (
          <tr key={kind} className="border-t border-border-faint text-text">
            <td className="px-3 py-1.5">{t(`${k}.kind.${kind}`)}</td>
            <td className="px-3 py-1.5 text-right tabular-nums">{summary.last[kind].toLocaleString()}</td>
            <td className="px-3 py-1.5 text-right tabular-nums">{summary.total[kind].toLocaleString()}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
