import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { SupplierDocumentAcquisition } from "@formulab/shared";
import "@/i18n";
import { UploadSummaryTable, uploadSummary } from "./UploadSummaryTable";

const doc = (documentType: string, selectedAt?: string, acquiredAt = "2026-11-01T00:00:00.000Z") =>
  ({ documentType, acquiredAt, ...(selectedAt ? { sourceFileSelection: { selectedAt } } : {}) }) as unknown as SupplierDocumentAcquisition;

const docs = [
  doc("FORMULATION", "2026-11-15T10:00:00.000Z"),
  doc("SDS", "2026-11-15T10:00:00.000Z"),
  doc("FORMULATION", "2026-11-16T20:34:39.254Z"),
  doc("FORMULATION", "2026-11-16T20:34:39.254Z"),
  doc("TDS", "2026-11-16T20:34:39.254Z"),
  doc("OTHER", "2026-11-16T20:34:39.254Z"),
  doc("SDS", undefined, "2026-11-02T00:00:00.000Z"),
];

describe("uploadSummary", () => {
  it("counts the most recent upload (one import job) and everything so far, per type", () => {
    const s = uploadSummary(docs, ["FORMULATION", "SDS", "TDS"]);
    expect(s.lastAt).toBe("2026-11-16T20:34:39.254Z");
    expect(s.last).toEqual({ FORMULATION: 2, SDS: 0, TDS: 1 });
    expect(s.total).toEqual({ FORMULATION: 3, SDS: 2, TDS: 1 });
  });

  it("treats a document without a file selection as its own upload", () => {
    const s = uploadSummary([doc("SDS", undefined, "2026-12-01T00:00:00.000Z"), ...docs], ["SDS"]);
    expect(s.last).toEqual({ SDS: 1 });
    expect(s.total).toEqual({ SDS: 3 });
  });
});

describe("UploadSummaryTable", () => {
  it("shows one row per requested type with the last-upload date", () => {
    render(<UploadSummaryTable documents={docs} kinds={["SDS"]} />);
    const table = screen.getByTestId("upload-summary");
    expect(within(table).getByText("Last upload (2026-11-16)")).toBeInTheDocument();
    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(2);
    expect(within(rows[1]!).getAllByRole("cell").map((c) => c.textContent)).toEqual(["SDS", "0", "2"]);
  });
});
