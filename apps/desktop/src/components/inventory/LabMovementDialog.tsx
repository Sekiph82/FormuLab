/**
 * ECO-03.015 — take raw material from an ERP lot for the lab: a sample draw, a laboratory trial or a
 * stability study. Sent as a contract 1.7.0 `stock.movement` (out, from the lot, in the material's ERP
 * unit). The ERP books it only after its QC manager approves; until the ERP's stock changes, FormuLab's
 * view of stock does not change either.
 */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { buildLabMovement, contractUnitFor, LAB_REASON_CODES, type ErpProjection, type LabReasonCode } from "@formulab/shared";
import { serverClientErpCommands, serverClientQueueErpCommand, serverClientReadErp, type ErpCommandRecord } from "@/lib/serverClient";

type Feed = { stockBalances: ErpProjection[]; lots: ErpProjection[]; materials: ErpProjection[]; warehouses: ErpProjection[] };

async function readFeed(): Promise<Feed> {
  const read = (e: string) => serverClientReadErp<ErpProjection[]>(e).then((r) => (Array.isArray(r?.records) ? r.records : []));
  const [stockBalances, lots, materials, warehouses] = await Promise.all(["stock_balance", "lot", "material", "warehouse"].map(read));
  return { stockBalances, lots, materials, warehouses };
}

export function LabMovementDialog({ stockRecordId, label, onClose }: { stockRecordId: string; label: string; onClose: () => void }) {
  const { t } = useTranslation("session");
  const [feed, setFeed] = useState<Feed | undefined>();
  const [kind, setKind] = useState<LabReasonCode>("LAB_SAMPLE");
  const [quantity, setQuantity] = useState("");
  const [reference, setReference] = useState("");
  const [reason, setReason] = useState("");
  const [issues, setIssues] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    readFeed().then(setFeed, (e) => setIssues([String(e instanceof Error ? e.message : e)]));
  }, []);

  const stock = feed?.stockBalances.find((r) => r.recordId === stockRecordId)?.data;
  const material = feed?.materials.find((r) => r.recordId === stock?.material_id)?.data;
  const unit = contractUnitFor(material?.uom);

  const send = async () => {
    if (!feed) return;
    const built = buildLabMovement({ ...feed, stockRecordId, kind, quantity, reference, reason });
    if (!built.ok) return setIssues(built.issues);
    setBusy(true);
    setIssues([]);
    try {
      await serverClientQueueErpCommand(built.command);
      setSent(true);
    } catch (e) {
      setIssues([String(e instanceof Error ? e.message : e)]);
    } finally {
      setBusy(false);
    }
  };

  const field = "w-full rounded border border-border bg-surface px-2 py-1 text-[12px] text-text";
  return (
    <div role="dialog" aria-label={t("labMovement.title")} className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
      <div className="w-[420px] space-y-2 rounded-lg border border-border bg-surface p-4 text-[12px]">
        <h2 className="text-[13px] font-semibold text-text">{t("labMovement.title")}</h2>
        <p className="font-mono text-[11px] text-muted">{label}</p>
        {sent ? (
          <p role="status" className="text-text">{t("labMovement.sent")}</p>
        ) : (
          <>
            <label className="block space-y-0.5">
              <span className="text-muted">{t("labMovement.kind")}</span>
              <select className={field} value={kind} onChange={(e) => setKind(e.target.value as LabReasonCode)}>
                {LAB_REASON_CODES.map((k) => (
                  <option key={k} value={k}>{t(`labMovement.kinds.${k}`)}</option>
                ))}
              </select>
            </label>
            {kind !== "LAB_SAMPLE" && (
              <label className="block space-y-0.5">
                <span className="text-muted">{t("labMovement.reference")}</span>
                <input className={field} value={reference} maxLength={64} onChange={(e) => setReference(e.target.value)} />
              </label>
            )}
            <label className="block space-y-0.5">
              <span className="text-muted">{t("labMovement.quantity", { unit: unit ?? "—" })}</span>
              <input className={field} inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
            </label>
            <label className="block space-y-0.5">
              <span className="text-muted">{t("labMovement.reason")}</span>
              <input className={field} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
            </label>
            <p className="text-[11px] text-muted">{t("labMovement.note")}</p>
          </>
        )}
        {issues.length > 0 && (
          <ul role="alert" className="list-disc pl-4 text-[11px] text-error">
            {issues.map((i) => <li key={i}>{i}</li>)}
          </ul>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="rounded px-2 py-1 text-muted hover:bg-surface-2">
            {sent ? t("labMovement.close") : t("labMovement.cancel")}
          </button>
          {!sent && (
            <button type="button" disabled={busy || !feed} onClick={() => void send()} className="rounded bg-accent px-2 py-1 text-white disabled:opacity-50">
              {t("labMovement.send")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

const LAB_KINDS = new Set<string>(LAB_REASON_CODES);

/** ECO-03.015: the person's lab movements, newest first, with the ERP's answer. */
export function LabMovementList({ refreshKey = 0 }: { refreshKey?: number }) {
  const { t } = useTranslation("session");
  const [rows, setRows] = useState<ErpCommandRecord[]>([]);
  useEffect(() => {
    serverClientErpCommands().then(
      (r) => setRows((Array.isArray(r?.records) ? r.records : []).filter((c) => c.type === "stock.movement" && LAB_KINDS.has(String(c.payload?.reason_code)))),
      () => setRows([]),
    );
  }, [refreshKey]);
  if (!rows.length) return null;
  return (
    <section aria-label={t("labMovement.recent")} className="border-t border-border px-3 py-2 text-[11px]">
      <h3 className="mb-1 font-medium text-text">{t("labMovement.recent")}</h3>
      <ul className="space-y-0.5 text-muted">
        {rows.slice(0, 20).map((c) => {
          const p = c.payload ?? {};
          const q = p.quantity as { value?: string; unit?: string } | undefined;
          const item = p.item as { code?: string } | undefined;
          const approval = c.result?.approval_request_id;
          return (
            <li key={c.id} className="flex flex-wrap gap-2">
              <span className="font-mono text-text">{item?.code ?? "—"}</span>
              <span>{String(p.lot_no ?? "—")}</span>
              <span className="tabular-nums">{q ? `${q.value} ${q.unit}` : "—"}</span>
              <span>{t(`labMovement.kinds.${p.reason_code as LabReasonCode}`)}{p.reference ? ` · ${String(p.reference)}` : ""}</span>
              <span className={c.state === "rejected" ? "text-error" : "text-text"}>{t(`labMovement.state.${c.state}`)}</span>
              {approval && <span className="font-mono">{t("labMovement.approvalId", { id: approval })}</span>}
              {c.state === "rejected" && c.lastError && <span className="text-error">{c.lastError}</span>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
