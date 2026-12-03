import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { can, labNotebookView, newId, type LabNotebookEntry, type LabNotebookReview } from "@formulab/shared";
import { listRecords, upsertRecords } from "@/lib/masterdata";
import { useTrustedActor } from "@/lib/currentActor";

const input = "w-full rounded-input border border-border bg-surface px-2 py-1 text-[12px] text-text";

/**
 * ECO-01.016: electronic lab notebook. Drafts are saved as revisions; locking freezes the entry;
 * a different person with laboratory approve rights reviews the locked revision. Corrections after
 * locking are new entries that amend the locked one. The backend enforces all of this.
 */
export function LabNotebookPanel({ formulationId, versionId }: { formulationId?: string; versionId?: string }) {
  const { t } = useTranslation("session");
  const actor = useTrustedActor();
  const [entries, setEntries] = useState<LabNotebookEntry[]>([]);
  const [reviews, setReviews] = useState<LabNotebookReview[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [draft, setDraft] = useState({ title: "", body: "", trialId: "", sampleCode: "" });
  const [amends, setAmends] = useState<string | undefined>();
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [e, r] = await Promise.all([listRecords("eln_entries"), listRecords("eln_reviews")]);
    setEntries(e);
    setReviews(r);
  }, []);
  useEffect(() => {
    void load().catch(() => {});
  }, [load]);

  const views = useMemo(() => labNotebookView(entries.filter((e) => !formulationId || e.formulationId === formulationId), reviews), [entries, reviews, formulationId]);
  const current = views.find((v) => v.latest.entryId === selected);
  const editable = !current || (current.latest.status === "draft" && current.latest.authorId === actor?.userId);
  const canReview = Boolean(actor && can(actor.role, "laboratory", "approve") && current?.latest.status === "locked" && current.latest.authorId !== actor.userId);

  const open = (entryId: string | null) => {
    setSelected(entryId);
    setAmends(undefined);
    const v = views.find((x) => x.latest.entryId === entryId);
    setDraft(v ? { title: v.latest.title, body: v.latest.body, trialId: v.latest.trialId ?? "", sampleCode: v.latest.sampleCode ?? "" } : { title: "", body: "", trialId: "", sampleCode: "" });
  };

  const write = async (collection: "eln_entries" | "eln_reviews", record: LabNotebookEntry | LabNotebookReview) => {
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

  const save = async (status: "draft" | "locked") => {
    const entryId = current?.latest.entryId ?? newId("eln");
    const ok = await write("eln_entries", {
      schemaVersion: "1.0", id: newId("elnrev"), entryId, title: draft.title.trim(), body: draft.body, status,
      formulationId: current?.latest.formulationId ?? formulationId, versionId: current?.latest.versionId ?? versionId,
      trialId: draft.trialId.trim() || undefined, sampleCode: draft.sampleCode.trim() || undefined,
      amendsEntryId: current ? current.latest.amendsEntryId : amends,
    });
    if (ok) setSelected(entryId);
  };

  const startAmendment = () => {
    if (!current) return;
    setAmends(current.latest.entryId);
    setSelected(null);
    setDraft({ title: `${current.latest.title} (${t("eln.correction")})`, body: current.latest.body, trialId: current.latest.trialId ?? "", sampleCode: current.latest.sampleCode ?? "" });
  };

  return (
    <div className="grid h-full min-h-0 grid-cols-[16rem_1fr] gap-0" data-testid="lab-notebook">
      <aside className="overflow-auto border-r border-border-faint p-3">
        <button type="button" onClick={() => open(null)} className="mb-2 w-full rounded-input border border-border px-2 py-1 text-xs text-text hover:bg-surface-2">{t("eln.newEntry")}</button>
        <ul className="space-y-1 text-[12px]">
          {views.map((v) => (
            <li key={v.latest.entryId}>
              <button type="button" onClick={() => open(v.latest.entryId)} className={`w-full rounded-input px-2 py-1 text-left hover:bg-surface-2 ${selected === v.latest.entryId ? "bg-surface-2" : ""}`}>
                <span className="block text-text">{v.latest.title}</span>
                <span className="block text-[11px] text-muted">{t(`eln.state.${v.state}`)} · r{v.latest.revision ?? "?"}</span>
              </button>
            </li>
          ))}
        </ul>
      </aside>

      <section className="overflow-auto p-4">
        <h2 className="text-[13px] font-medium text-text">{t("eln.title")}</h2>
        <p className="text-[11px] text-muted">{t("eln.hint")}</p>
        {amends && <p className="mt-1 text-[11px] text-warn">{t("eln.amending", { entry: amends })}</p>}

        <div className="mt-3 space-y-2">
          <label className="block text-[11px] text-muted">{t("eln.entryTitle")}<input value={draft.title} readOnly={!editable} onChange={(e) => setDraft({ ...draft, title: e.target.value })} className={input} /></label>
          <label className="block text-[11px] text-muted">{t("eln.body")}<textarea rows={10} value={draft.body} readOnly={!editable} onChange={(e) => setDraft({ ...draft, body: e.target.value })} className={`${input} font-mono`} /></label>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block text-[11px] text-muted">{t("eln.trial")}<input value={draft.trialId} readOnly={!editable} onChange={(e) => setDraft({ ...draft, trialId: e.target.value })} className={input} /></label>
            <label className="block text-[11px] text-muted">{t("eln.sample")}<input value={draft.sampleCode} readOnly={!editable} onChange={(e) => setDraft({ ...draft, sampleCode: e.target.value })} className={input} /></label>
          </div>
          {editable ? (
            <div className="flex gap-2">
              <button type="button" disabled={!draft.title.trim()} onClick={() => void save("draft")} className="rounded-input border border-border px-3 py-1.5 text-xs text-text hover:bg-surface-2 disabled:opacity-40">{t("eln.saveDraft")}</button>
              <button type="button" disabled={!draft.title.trim() || !draft.body.trim()} onClick={() => void save("locked")} className="rounded-input bg-accent px-3 py-1.5 text-xs font-medium text-accent-fg hover:opacity-90 disabled:opacity-40">{t("eln.lock")}</button>
            </div>
          ) : current?.latest.status === "locked" ? (
            <p className="text-[11px] text-muted">{t("eln.lockedLine", { by: current.latest.authorId ?? "—", at: current.latest.lockedAt ?? "—", digest: current.latest.contentDigest?.slice(0, 12) ?? "—" })}</p>
          ) : (
            <p className="text-[11px] text-muted">{t("eln.authorOnly")}</p>
          )}
          {error && <p role="alert" className="text-[11px] text-error">{error}</p>}
        </div>

        {current?.latest.status === "locked" && (
          <div className="mt-4 border-t border-border-faint pt-3">
            {current.reviews.map((r) => (
              <p key={r.id} className="text-[11px] text-muted">{t("eln.reviewLine", { decision: t(`eln.decision.${r.decision}`), by: r.reviewerId ?? "—", role: r.reviewerRole ?? "—", at: r.reviewedAt ?? "—", comment: r.comment })}</p>
            ))}
            {canReview && (
              <div className="mt-2 space-y-2">
                <label className="block text-[11px] text-muted">{t("eln.reviewComment")}<textarea rows={2} value={comment} onChange={(e) => setComment(e.target.value)} className={input} /></label>
                <div className="flex gap-2">
                  {(["approved", "returned"] as const).map((decision) => (
                    <button key={decision} type="button" disabled={!comment.trim()}
                      onClick={() => void write("eln_reviews", { schemaVersion: "1.0", id: newId("elnreview"), entryId: current.latest.entryId, decision, comment: comment.trim() }).then((ok) => ok && setComment(""))}
                      className="rounded-input border border-border px-3 py-1.5 text-xs text-text hover:bg-surface-2 disabled:opacity-40">
                      {t(`eln.review.${decision}`)}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {current.latest.authorId === actor?.userId && (
              <button type="button" onClick={startAmendment} className="mt-2 text-[11px] text-accent hover:underline">{t("eln.amend")}</button>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
