import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  SAMPLE_EVENT_TYPES,
  SAMPLE_TYPES,
  deriveSampleState,
  newId,
  sampleEventProblems,
  type LabSample,
  type LabSampleEvent,
} from "@formulab/shared";
import { listRecords, upsertRecords } from "@/lib/masterdata";

type EventType = (typeof SAMPLE_EVENT_TYPES)[number];
const input = "w-full rounded-input border border-border bg-surface px-2 py-1 text-[12px] text-text";

/**
 * ECO-01.015: laboratory sample register — receipt, location, custody chain, use and disposal.
 * Receipt records and events are immutable; who recorded them and when is stamped by the backend.
 */
export function SamplesPanel({ formulationId, versionId }: { formulationId?: string; versionId?: string }) {
  const { t } = useTranslation("session");
  const [samples, setSamples] = useState<LabSample[]>([]);
  const [events, setEvents] = useState<LabSampleEvent[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ sampleCode: "", sampleType: "trial_batch" as LabSample["sampleType"], description: "", location: "", custodian: "", receivedQuantity: "", unit: "g", supplierLot: "", expiresAt: "" });
  const [ev, setEv] = useState<{ eventType: EventType; value: string }>({ eventType: "moved", value: "" });

  const load = useCallback(async () => {
    const [s, e] = await Promise.all([listRecords("lab_samples"), listRecords("lab_sample_events")]);
    setSamples(s);
    setEvents(e);
  }, []);
  useEffect(() => {
    void load().catch(() => {});
  }, [load]);

  const save = async (collection: "lab_samples" | "lab_sample_events", record: LabSample | LabSampleEvent) => {
    setError(null);
    try {
      await upsertRecords(collection, [record] as never);
      await load();
      return true;
    } catch (cause) {
      setError(String(cause instanceof Error ? cause.message : cause));
      return false;
    }
  };

  const register = async () => {
    const ok = await save("lab_samples", {
      schemaVersion: "1.0", id: newId("sample"), sampleCode: form.sampleCode.trim(), sampleType: form.sampleType, description: form.description.trim(),
      formulationId, versionId, location: form.location.trim(), custodian: form.custodian.trim(),
      receivedQuantity: form.receivedQuantity || undefined, unit: form.receivedQuantity ? form.unit : undefined,
      supplierLot: form.supplierLot.trim() || undefined, expiresAt: form.expiresAt || undefined,
    });
    if (ok) setForm((f) => ({ ...f, sampleCode: "", description: "", receivedQuantity: "", supplierLot: "", expiresAt: "" }));
  };

  const now = new Date().toISOString();
  const current = samples.find((s) => s.sampleCode === selected);
  const state = current ? deriveSampleState(current, events, now) : undefined;
  const field = { moved: "location", transferred: "custodian", used: "quantityUsed", disposed: "reason" } as const;
  const draftEvent = { eventType: ev.eventType, [field[ev.eventType]]: ev.value.trim() || undefined } as Pick<LabSampleEvent, "eventType" | "location" | "custodian" | "quantityUsed" | "reason">;
  const problems = state ? sampleEventProblems(state, draftEvent) : [];

  return (
    <div className="h-full overflow-auto px-5 py-4" data-testid="samples-panel">
      <h2 className="text-[13px] font-medium text-text">{t("samples.title")}</h2>
      <p className="text-[11px] text-muted">{t("samples.hint")}</p>

      <section className="mt-3 grid gap-2 rounded-card border border-border p-3 sm:grid-cols-3">
        <label className="text-[11px] text-muted">{t("samples.code")}<input value={form.sampleCode} onChange={(e) => setForm({ ...form, sampleCode: e.target.value })} className={input} /></label>
        <label className="text-[11px] text-muted">{t("samples.type")}
          <select value={form.sampleType} onChange={(e) => setForm({ ...form, sampleType: e.target.value as LabSample["sampleType"] })} className={input}>
            {SAMPLE_TYPES.map((x) => <option key={x} value={x}>{t(`samples.types.${x}`)}</option>)}
          </select>
        </label>
        <label className="text-[11px] text-muted">{t("samples.description")}<input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className={input} /></label>
        <label className="text-[11px] text-muted">{t("samples.location")}<input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} className={input} /></label>
        <label className="text-[11px] text-muted">{t("samples.custodian")}<input value={form.custodian} onChange={(e) => setForm({ ...form, custodian: e.target.value })} className={input} /></label>
        <label className="text-[11px] text-muted">{t("samples.quantity")}<input value={form.receivedQuantity} inputMode="decimal" onChange={(e) => setForm({ ...form, receivedQuantity: e.target.value.replace(/[^\d.]/g, "") })} className={input} /></label>
        <label className="text-[11px] text-muted">{t("samples.lot")}<input value={form.supplierLot} onChange={(e) => setForm({ ...form, supplierLot: e.target.value })} className={input} /></label>
        <label className="text-[11px] text-muted">{t("samples.expires")}<input type="date" value={form.expiresAt} onChange={(e) => setForm({ ...form, expiresAt: e.target.value })} className={input} /></label>
        <div className="flex items-end">
          <button type="button" disabled={!form.sampleCode.trim() || !form.description.trim() || !form.location.trim() || !form.custodian.trim()} onClick={() => void register()}
            className="rounded-input bg-accent px-3 py-1.5 text-xs font-medium text-accent-fg hover:opacity-90 disabled:opacity-40">
            {t("samples.register")}
          </button>
        </div>
      </section>
      {error && <p role="alert" className="mt-2 text-[11px] text-error">{error}</p>}

      <table className="mt-3 w-full text-left text-[12px]">
        <tbody>
          {samples.map((s) => {
            const st = deriveSampleState(s, events, now);
            return (
              <tr key={s.id} onClick={() => setSelected(s.sampleCode)} className={`cursor-pointer border-t border-border-faint ${selected === s.sampleCode ? "bg-surface-2" : ""}`}>
                <td className="py-1 pr-2 font-mono text-text">{s.sampleCode}</td>
                <td className="py-1 pr-2 text-text">{s.description}</td>
                <td className="py-1 pr-2 text-muted">{st.location} · {st.custodian}</td>
                <td className="py-1 pr-2 text-muted">{st.remainingQuantity !== undefined ? `${st.remainingQuantity} ${s.unit ?? ""}` : t("samples.quantityUnknown")}</td>
                <td className={st.status === "disposed" ? "py-1 text-muted" : st.expired ? "py-1 text-warn" : "py-1 text-ok"}>
                  {st.status === "disposed" ? t("samples.disposed") : st.expired ? t("samples.expired") : t("samples.inStorage")}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {current && state && (
        <section className="mt-3 rounded-card border border-border p-3">
          <h3 className="text-[12px] font-medium text-text">{t("samples.chain", { code: current.sampleCode })}</h3>
          <ol className="mt-1 list-decimal pl-5 text-[11px] text-muted">
            <li>{t("samples.receivedLine", { by: current.receivedBy ?? "—", at: current.receivedAt ?? "—", location: current.location, custodian: current.custodian })}</li>
            {state.chain.map((e) => (
              <li key={e.id}>{t(`samples.events.${e.eventType}`)}: {e.location ?? e.custodian ?? e.quantityUsed ?? e.reason} — {e.recordedBy ?? "—"}, {e.recordedAt ?? "—"}</li>
            ))}
          </ol>
          {state.status !== "disposed" && (
            <div className="mt-2 flex flex-wrap items-end gap-2">
              <select aria-label={t("samples.eventType")} value={ev.eventType} onChange={(e) => setEv({ eventType: e.target.value as EventType, value: "" })} className="rounded-input border border-border bg-surface px-2 py-1 text-[12px]">
                {SAMPLE_EVENT_TYPES.map((x) => <option key={x} value={x}>{t(`samples.events.${x}`)}</option>)}
              </select>
              <input aria-label={t(`samples.eventValue.${ev.eventType}`)} placeholder={t(`samples.eventValue.${ev.eventType}`)} value={ev.value} onChange={(e) => setEv({ ...ev, value: e.target.value })} className="rounded-input border border-border bg-surface px-2 py-1 text-[12px]" />
              <button type="button" disabled={problems.length > 0}
                onClick={() => void save("lab_sample_events", { schemaVersion: "1.0", id: newId("sev"), sampleCode: current.sampleCode, ...draftEvent }).then((ok) => ok && setEv({ ...ev, value: "" }))}
                className="rounded-input border border-border px-3 py-1 text-xs text-text hover:bg-surface-2 disabled:opacity-40">
                {t("samples.record")}
              </button>
              {ev.value && problems.map((p) => <span key={p} className="text-[11px] text-warn">{p}</span>)}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
