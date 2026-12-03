/** ECO-01.016: drafts, locking, independent review and corrections in the lab notebook. */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LabNotebookEntry, LabNotebookReview } from "@formulab/shared";
import { LabNotebookPanel } from "./LabNotebookPanel";

let actor: { userId: string; role: string; displayName: string } | null = null;
let entries: LabNotebookEntry[] = [];
let reviews: LabNotebookReview[] = [];
const upsert = vi.fn();
vi.mock("@/lib/currentActor", () => ({ useTrustedActor: () => actor }));
vi.mock("@/lib/masterdata", () => ({
  listRecords: async (c: string) => (c === "eln_entries" ? entries : reviews),
  upsertRecords: (c: string, r: unknown[]) => upsert(c, r),
}));

const locked: LabNotebookEntry = {
  schemaVersion: "1.0", id: "r2", entryId: "eln-1", revision: 2, title: "Batch 3 viscosity", body: "Rose to 4200 cP.", status: "locked",
  formulationId: "f1", authorId: "usr_author", createdAt: "2026-12-02T10:00:00Z", lockedAt: "2026-12-02T10:00:00Z", contentDigest: "abcdef0123456789".padEnd(64, "0"),
};

beforeEach(() => {
  entries = [];
  reviews = [];
  upsert.mockReset().mockResolvedValue({ inserted: 1 });
});

describe("LabNotebookPanel", () => {
  it("saves a draft and locks without sending author, revision or digest", async () => {
    actor = { userId: "usr_author", role: "researcher", displayName: "A" };
    render(<LabNotebookPanel formulationId="f1" versionId="v1" />);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Title"), "Batch 4");
    await user.type(screen.getByLabelText("Entry"), "pH 6.8 after neutralisation.");
    await user.click(screen.getByRole("button", { name: "Lock entry" }));
    const [collection, records] = upsert.mock.calls[0];
    expect(collection).toBe("eln_entries");
    expect(records[0]).toMatchObject({ title: "Batch 4", status: "locked", formulationId: "f1", versionId: "v1" });
    for (const key of ["authorId", "revision", "contentDigest", "lockedAt"]) expect(records[0]).not.toHaveProperty(key);
  });

  it("lets a different approver review a locked entry, but not the author", async () => {
    entries = [locked];
    actor = { userId: "usr_author", role: "owner", displayName: "A" };
    const { unmount } = render(<LabNotebookPanel formulationId="f1" />);
    const user = userEvent.setup();
    await user.click(await screen.findByText("Batch 3 viscosity"));
    expect(screen.getByLabelText("Title")).toHaveAttribute("readonly");
    expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Record a correction" })).toBeInTheDocument();
    unmount();

    actor = { userId: "usr_manager", role: "research_manager", displayName: "M" };
    render(<LabNotebookPanel formulationId="f1" />);
    await user.click(await screen.findByText("Batch 3 viscosity"));
    await user.type(screen.getByLabelText("Review comment"), "Method and values checked.");
    await user.click(screen.getByRole("button", { name: "Approve" }));
    const [collection, records] = upsert.mock.calls[0];
    expect(collection).toBe("eln_reviews");
    expect(records[0]).toMatchObject({ entryId: "eln-1", decision: "approved" });
    for (const key of ["reviewerId", "contentDigest", "revision"]) expect(records[0]).not.toHaveProperty(key);
  });

  it("starts a correction as a new entry that amends the locked one", async () => {
    entries = [locked];
    actor = { userId: "usr_author", role: "researcher", displayName: "A" };
    render(<LabNotebookPanel formulationId="f1" />);
    const user = userEvent.setup();
    await user.click(await screen.findByText("Batch 3 viscosity"));
    await user.click(screen.getByRole("button", { name: "Record a correction" }));
    expect(screen.getByText("This entry amends eln-1.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save draft" }));
    const record = upsert.mock.calls[0][1][0];
    expect(record.amendsEntryId).toBe("eln-1");
    expect(record.entryId).not.toBe("eln-1");
  });
});
