import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import "@/i18n";
import { SourceExplorerScreen, fileKindOf } from "./SourceExplorerScreen";

const store = new Map<string, Record<string, unknown>[]>();
const upsertRecords = vi.fn(() => Promise.resolve({ inserted: 0, updated: 0, total: 0 }));
vi.mock("@/lib/masterdata", () => ({
  listRecords: (collection: string) => Promise.resolve(store.get(collection) ?? []),
  upsertRecords: (...a: unknown[]) => upsertRecords(...(a as [])),
  deleteRecord: () => Promise.resolve(),
  nowIso: () => "2026-01-01T00:00:00.000Z",
}));

const csv = (name: string, text: string) => new File([text], name, { type: "text/csv" });

beforeEach(() => {
  store.clear();
  upsertRecords.mockClear();
});

describe("fileKindOf", () => {
  it("reads the kind from the extension and refuses what the engine cannot read", () => {
    expect(fileKindOf("Materials.XLSX")).toBe("xlsx");
    expect(fileKindOf("a.b.csv")).toBe("csv");
    expect(fileKindOf("sds.pdf")).toBeNull();
    expect(fileKindOf("noext")).toBeNull();
  });
});

describe("SourceExplorerScreen without a selected connection", () => {
  it("explains itself and lets a file be inspected with no saved connection, never persisting one", async () => {
    const user = userEvent.setup();
    render(<SourceExplorerScreen connection={null} onCreateMappingProfile={() => undefined} />);
    expect(await screen.findByText(/Look inside an outside data source/)).toBeInTheDocument();
    expect(screen.getByText(/No saved connections yet/)).toBeInTheDocument();

    await user.upload(screen.getByLabelText("Quick look at a file"), csv("materials.csv", "MaterialID,MaterialName\nMAT-1,Glycerin\nMAT-2,Water"));
    await user.click(screen.getByRole("button", { name: "Test / Discover" }));

    const sample = await screen.findByText("Sample Records");
    expect(within(sample.closest("section") ?? document.body).getByText("Glycerin")).toBeInTheDocument();
    expect(screen.getByText("Schema")).toBeInTheDocument();
    // A quick look is never a saved connection: no status write, no mapping profile from it.
    expect(upsertRecords).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /mapping profile/i })).toBeNull();
  });

  it("refuses a file type the connector engine cannot read", async () => {
    const user = userEvent.setup({ applyAccept: false });
    render(<SourceExplorerScreen connection={null} />);
    await user.upload(screen.getByLabelText("Quick look at a file"), new File(["%PDF"], "sds.pdf", { type: "application/pdf" }));
    expect(await screen.findByText(/This file type cannot be read/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Test / Discover" })).toBeNull();
  });

  it("lists saved, non-archived connections and selects one from the page", async () => {
    const user = userEvent.setup();
    const base = { schemaVersion: "1.0", connectorType: "FILE", fileKind: "csv", status: "never_tested", lifecycleState: "configured", mappingProfileCount: 0, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", createdBy: "local" };
    store.set("connector_connections", [
      { ...base, code: "c1", name: "ERP materials", sourceSystemId: "erp", archived: false },
      { ...base, code: "c2", name: "Old export", sourceSystemId: "old", archived: true },
    ]);
    const onSelect = vi.fn();
    render(<SourceExplorerScreen connection={null} onSelectConnection={onSelect} />);
    const select = await screen.findByLabelText("Saved connection");
    expect(within(select).queryByText(/Old export/)).toBeNull();
    await user.selectOptions(select, "c1");
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ code: "c1", name: "ERP materials" }));
  });
});
