import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  REGULATORY_JURISDICTIONS,
  SEED_REGULATORY_RULES,
  assessRegulatoryChange,
  can,
  newId,
  type ApprovalRecord,
  type FormulationVersion,
  type RawMaterial,
  type RegulatoryChange,
  type RegulatoryJurisdiction,
  type RegulatoryReverification,
  type RegulatoryRule,
} from "@formulab/shared";
import { listRecords, listRecordsSeeded, upsertRecords } from "@/lib/masterdata";
import { listApprovalRecords } from "@/lib/formulations";
import { useTrustedActor } from "@/lib/currentActor";

const field = "w-full rounded-input border border-border bg-surface px-2 py-1 text-[12px] text-text";

/**
 * ECO-01.019: record regulatory changes and see which rules and which of this project's versions
 * need re-verification. Flags clear only when a person with regulatory verify rights records an outcome.
 */
export function RegulatoryChangesCard({ formulationId, versions, materials }: { formulationId: string; versions: FormulationVersion[]; materials: RawMaterial[] }) {
  const { t } = useTranslation("session");
  const actor = useTrustedActor();
  const [changes, setChanges] = useState<RegulatoryChange[]>([]);
  const [reverifications, setReverifications] = useState<RegulatoryReverification[]>([]);
  const [rules, setRules] = useState<RegulatoryRule[]>([]);
  const [approvals, setApprovals] = useState<ApprovalRecord[]>([]);
  const [form, setForm] = useState({ jurisdiction: "KE" as RegulatoryJurisdiction, title: "", sourceReference: "", publishedAt: "", ruleIds: [] as string[], cas: "" });
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [c, r, rl, ap] = await Promise.all([
      listRecords("regulatory_changes"), listRecords("regulatory_reverifications"),
      listRecordsSeeded("regulatory_rules", SEED_REGULATORY_RULES), listApprovalRecords(formulationId),
    ]);
    setChanges(c);
    setReverifications(r);
    setRules(rl);
    setApprovals(ap);
  }, [formulationId]);
  useEffect(() => {
    void load().catch(() => {});
  }, [load]);

  const impacts = useMemo(() => changes.map((c) => assessRegulatoryChange(c, { rules, versions, materials, approvals, reverifications })), [changes, rules, versions, materials, approvals, reverifications]);
  const canVerify = Boolean(actor && can(actor.role, "regulatory", "verify"));

  const write = async (collection: "regulatory_changes" | "regulatory_reverifications", record: RegulatoryChange | RegulatoryReverification) => {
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

  const record = async () => {
    const ok = await write("regulatory_changes", {
      schemaVersion: "1.0", id: newId("regchange"), jurisdiction: form.jurisdiction, title: form.title.trim(), sourceReference: form.sourceReference.trim(),
      publishedAt: form.publishedAt, affectedRuleIds: form.ruleIds, affectedCasNumbers: form.cas.split(/[;,\s]+/).filter(Boolean),
    });
    if (ok) setForm({ ...form, title: "", sourceReference: "", ruleIds: [], cas: "" });
  };

  const reverify = (changeId: string, subjectType: RegulatoryReverification["subjectType"], subjectId: string, outcome: RegulatoryReverification["outcome"]) =>
    void write("regulatory_reverifications", { schemaVersion: "1.0", id: newId("reverify"), changeId, subjectType, subjectId, outcome, notes: (notes[`${changeId}:${subjectId}`] ?? "").trim() });

  const subjectRow = (changeId: string, subjectType: RegulatoryReverification["subjectType"], subjectId: string, label: string, reasons: string[], rv?: RegulatoryReverification) => {
    const key = `${changeId}:${subjectId}`;
    return (
      <li key={key} className="border-t border-border-faint py-1">
        <span className="text-text">{label}</span> {reasons.length > 0 && <span className="text-muted">— {reasons.join(" ")}</span>}
        {rv ? (
          <span className={rv.outcome === "still_compliant" ? "ml-2 text-ok" : "ml-2 text-warn"}>{t("regChanges.done", { outcome: t(`regChanges.outcome.${rv.outcome}`), by: rv.verifiedBy ?? "—", at: rv.verifiedAt ?? "—" })}</span>
        ) : canVerify ? (
          <span className="ml-2 inline-flex flex-wrap items-center gap-1">
            <input aria-label={t("regChanges.notes")} placeholder={t("regChanges.notes")} value={notes[key] ?? ""} onChange={(e) => setNotes({ ...notes, [key]: e.target.value })} className="rounded-input border border-border bg-surface px-1.5 py-0.5 text-[11px]" />
            {(["still_compliant", "action_required"] as const).map((o) => (
              <button key={o} type="button" disabled={!(notes[key] ?? "").trim()} onClick={() => reverify(changeId, subjectType, subjectId, o)} className="rounded-input border border-border px-1.5 py-0.5 text-[11px] text-text hover:bg-surface-2 disabled:opacity-40">{t(`regChanges.outcome.${o}`)}</button>
            ))}
          </span>
        ) : (
          <span className="ml-2 text-warn">{t("regChanges.open")}</span>
        )}
      </li>
    );
  };

  return (
    <section className="mx-4 my-3 rounded-card border border-border px-3 py-2.5" data-testid="regulatory-changes">
      <h3 className="text-[12px] font-medium text-text">{t("regChanges.title")}</h3>
      <p className="text-[11px] text-muted">{t("regChanges.hint")}</p>
      <div className="mt-2 grid gap-2 sm:grid-cols-4">
        <label className="text-[11px] text-muted">{t("regChanges.jurisdiction")}
          <select value={form.jurisdiction} onChange={(e) => setForm({ ...form, jurisdiction: e.target.value as RegulatoryJurisdiction })} className={field}>
            {REGULATORY_JURISDICTIONS.map((j) => <option key={j} value={j}>{j}</option>)}
          </select>
        </label>
        <label className="text-[11px] text-muted sm:col-span-2">{t("regChanges.changeTitle")}<input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className={field} /></label>
        <label className="text-[11px] text-muted">{t("regChanges.published")}<input type="date" value={form.publishedAt} onChange={(e) => setForm({ ...form, publishedAt: e.target.value })} className={field} /></label>
        <label className="text-[11px] text-muted sm:col-span-2">{t("regChanges.source")}<input value={form.sourceReference} onChange={(e) => setForm({ ...form, sourceReference: e.target.value })} className={field} /></label>
        <label className="text-[11px] text-muted">{t("regChanges.rules")}
          <select multiple value={form.ruleIds} onChange={(e) => setForm({ ...form, ruleIds: [...e.target.selectedOptions].map((o) => o.value) })} className={`${field} h-16`}>
            {rules.filter((r) => r.jurisdiction === form.jurisdiction).map((r) => <option key={r.id} value={r.id}>{r.code}</option>)}
          </select>
        </label>
        <label className="text-[11px] text-muted">{t("regChanges.cas")}<input value={form.cas} onChange={(e) => setForm({ ...form, cas: e.target.value })} className={field} /></label>
      </div>
      <button type="button" disabled={!form.title.trim() || !form.sourceReference.trim() || !form.publishedAt || (form.ruleIds.length === 0 && !form.cas.trim())} onClick={() => void record()}
        className="mt-2 rounded-input border border-border px-3 py-1 text-xs text-text hover:bg-surface-2 disabled:opacity-40">
        {t("regChanges.record")}
      </button>
      {error && <p role="alert" className="mt-1 text-[11px] text-error">{error}</p>}

      {impacts.map((i) => (
        <div key={i.change.id} className="mt-3 text-[11px]">
          <p className="font-medium text-text">{i.change.jurisdiction} · {i.change.title} <span className="font-normal text-muted">({i.change.sourceReference}, {i.change.publishedAt})</span></p>
          <p className={i.openCount ? "text-warn" : "text-ok"}>{t("regChanges.openCount", { count: i.openCount })}</p>
          <ul>
            {i.rules.map((r) => subjectRow(i.change.id, "rule", r.ruleId, t("regChanges.ruleLabel", { code: r.code }), [], r.reverification))}
            {i.versions.map((v) => subjectRow(i.change.id, "formulation_version", v.versionId, t("regChanges.versionLabel", { version: versions.find((x) => x.id === v.versionId)?.versionNumber ?? v.versionId }), v.reasons, v.reverification))}
          </ul>
        </div>
      ))}
    </section>
  );
}
