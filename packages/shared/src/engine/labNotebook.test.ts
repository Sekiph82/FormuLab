import { describe, expect, it } from "vitest";
import { labNotebookView } from "./labNotebook";
import type { LabNotebookEntry, LabNotebookReview } from "../schemas/labNotebook";

const rev = (entryId: string, revision: number, status: "draft" | "locked", over: Partial<LabNotebookEntry> = {}): LabNotebookEntry => ({
  schemaVersion: "1.0", id: `${entryId}-${revision}`, entryId, revision, title: "T", body: `b${revision}`, status,
  authorId: "usr_a", createdAt: `2026-12-0${revision}T00:00:00Z`, contentDigest: `${entryId}-d${revision}`, ...over,
});
const review = (decision: "approved" | "returned", digest: string, at: string): LabNotebookReview => ({
  schemaVersion: "1.0", id: `rv-${at}`, entryId: "e1", decision, comment: "c", contentDigest: digest, reviewedAt: at, reviewerId: "usr_m",
});

describe("ECO-01.016 lab notebook view", () => {
  it("groups revisions, takes the latest, and derives state from reviews of the locked digest only", () => {
    const entries = [rev("e1", 2, "locked"), rev("e1", 1, "draft"), rev("e2", 1, "draft", { amendsEntryId: "e1", createdAt: "2026-12-05T00:00:00Z" })];
    expect(labNotebookView(entries, []).find((v) => v.latest.entryId === "e1")?.state).toBe("locked_awaiting_review");
    const views = labNotebookView(entries, [review("returned", "e1-d2", "2026-12-03"), review("approved", "e1-d2", "2026-12-04"), review("approved", "stale", "2026-12-06")]);
    const e1 = views.find((v) => v.latest.entryId === "e1")!;
    expect(e1.latest.revision).toBe(2);
    expect(e1.revisions.map((r) => r.revision)).toEqual([1, 2]);
    expect(e1.reviews).toHaveLength(2);
    expect(e1.state).toBe("approved");
    expect(e1.amendedBy).toEqual(["e2"]);
    expect(views[0].latest.entryId).toBe("e2");
    expect(views[0].state).toBe("draft");
  });
});
