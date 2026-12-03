/** Closing the window prompts only for draft work that is not on disk yet. Opening a project whose
 *  draft was already saved (for example from the Approval page) must not count as unsaved work. */
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FormulationDraft } from "@formulab/shared";
import { useFormulationWorkspace } from "./useFormulationWorkspace";
import { hasUnsavedWork } from "@/lib/unsavedWork";

const store = { draft: null as FormulationDraft | null, saveDraft: vi.fn() };
vi.mock("@/lib/formulations", () => ({
  readFormulation: async () => ({ formulation: { id: "f1", code: "F1", name: "Shampoo", productFamilyCode: "HC-SHAMPOO", targetBatchKg: "100" }, versions: [] }),
  readAuditLog: async () => [],
  readDraft: async () => store.draft,
  saveDraft: (d: FormulationDraft) => store.saveDraft(d),
  discardDraft: vi.fn(),
  appendAudit: vi.fn(),
  auditEvent: vi.fn(),
  saveFormulation: vi.fn(),
  saveFormulationVersion: vi.fn(),
}));
vi.mock("@/lib/masterdata", () => ({ listRecords: async () => [] }));
vi.mock("@/lib/tauri", async (orig) => ({ ...(await orig<typeof import("@/lib/tauri")>()), logDebug: vi.fn() }));

const line = { id: "l1", phase: "A", displayName: "Water", functions: [], percent: "80", isQsToHundred: true } as never;
const savedDraft: FormulationDraft = { schemaVersion: "1.0", formulationId: "f1", lines: [line], basisBatchKg: "100", updatedAt: "2026-12-01T00:00:00Z", dirty: true };

beforeEach(() => {
  store.draft = null;
  store.saveDraft.mockReset().mockResolvedValue(undefined);
});

describe("useFormulationWorkspace — unsaved work", () => {
  it("does not treat a draft already on disk as unsaved, and does not rewrite it", async () => {
    store.draft = savedDraft;
    const { result, unmount } = renderHook(() => useFormulationWorkspace("f1"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.dirty).toBe(true); // still differs from any saved version
    expect(hasUnsavedWork()).toBe(false);
    await new Promise((r) => setTimeout(r, 1300));
    expect(store.saveDraft).not.toHaveBeenCalled();
    unmount();
  });

  it("an edit is unsaved until autosave has written it", async () => {
    store.draft = savedDraft;
    const { result, unmount } = renderHook(() => useFormulationWorkspace("f1"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => result.current.draft.set({ ...savedDraft, lines: [{ ...(line as object), percent: "75" } as never] }));
    expect(hasUnsavedWork()).toBe(true);
    await waitFor(() => expect(store.saveDraft).toHaveBeenCalledTimes(1), { timeout: 3000 });
    await waitFor(() => expect(hasUnsavedWork()).toBe(false));
    unmount();
  });
});
