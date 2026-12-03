/** ECO-01.016 — current view of notebook entries from their revision rows and reviews. */
import type { LabNotebookEntry, LabNotebookReview } from "../schemas/labNotebook";

export interface LabNotebookEntryView {
  latest: LabNotebookEntry;
  revisions: LabNotebookEntry[];
  /** Reviews of the locked revision, newest last. */
  reviews: LabNotebookReview[];
  state: "draft" | "locked_awaiting_review" | "approved" | "returned";
  /** Entries that amend this one. */
  amendedBy: string[];
}

export function labNotebookView(entries: LabNotebookEntry[], reviews: LabNotebookReview[]): LabNotebookEntryView[] {
  const byEntry = new Map<string, LabNotebookEntry[]>();
  for (const e of entries) byEntry.set(e.entryId, [...(byEntry.get(e.entryId) ?? []), e]);
  return [...byEntry.values()]
    .map((revisions) => {
      revisions.sort((a, b) => (a.revision ?? 0) - (b.revision ?? 0));
      const latest = revisions[revisions.length - 1];
      const own = reviews
        .filter((r) => r.entryId === latest.entryId && r.contentDigest && r.contentDigest === latest.contentDigest)
        .sort((a, b) => (a.reviewedAt ?? "").localeCompare(b.reviewedAt ?? ""));
      const last = own[own.length - 1];
      const state: LabNotebookEntryView["state"] =
        latest.status === "draft" ? "draft" : !last ? "locked_awaiting_review" : last.decision === "approved" ? "approved" : "returned";
      return { latest, revisions, reviews: own, state, amendedBy: entries.filter((e) => e.amendsEntryId === latest.entryId && e.revision === 1).map((e) => e.entryId) };
    })
    .sort((a, b) => (b.latest.createdAt ?? "").localeCompare(a.latest.createdAt ?? ""));
}
