/** ECO-03.017 — a finished, reviewed stability study goes to the ERP keyed by its version's release. */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { StabilityErpCard } from "./StabilityErpCard";

const bridge = { status: vi.fn(), releases: vi.fn(), commands: vi.fn(), queue: vi.fn() };
vi.mock("@/lib/tauri", async (orig) => ({ ...(await orig<typeof import("@/lib/tauri")>()), isTauri: true }));
vi.mock("@/lib/serverClient", () => ({
  serverClientStatus: () => bridge.status(),
  serverClientReleases: (id: string) => bridge.releases(id),
  serverClientErpCommands: () => bridge.commands(),
  serverClientQueueErpCommand: (c: unknown) => bridge.queue(c),
}));

const RELEASE = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const SUBJECT = "b8d0a2f1-9e44-4a58-8a3c-2d1f7e6b5c40";
const study = { id: "stab-1", projectId: "f1", status: "completed", sourceType: "saved_version", sourceFormulaVersionId: "v1", hasOpenCriticalFailure: false, conditionIds: ["cond-25c"], timePointIds: ["tp-initial", "tp-3mo"] } as never;
const result = (id: string, tp: string, mean: string, reviewed: boolean) =>
  ({ id, studyId: "stab-1", sampleId: "s", conditionId: "cond-25c", timePointId: tp, testDefinitionId: "PH", resultType: "numeric", replicates: [], stats: { count: 3, mean }, passFail: "pass", unit: "pH", ...(reviewed ? { reviewedBy: "qa", reviewedAt: "2026-12-15T09:00:00.000Z" } : {}) }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  bridge.status.mockResolvedValue({ signedIn: true, user: { id: "u1", companyId: "co", username: "qm", displayName: "POVU QA", role: "quality_manager", idpSubject: SUBJECT } });
  bridge.releases.mockResolvedValue({ records: [{ releaseId: RELEASE, versionId: "v1", state: "imported", events: [] }], source: "server", fetchedAt: 1 });
  bridge.commands.mockResolvedValue({ records: [], source: "server", fetchedAt: 1 });
  bridge.queue.mockResolvedValue({});
});

describe("StabilityErpCard", () => {
  it("sends the reviewed results with the stated shelf life, then shows the ERP's answer", async () => {
    const user = userEvent.setup();
    render(<StabilityErpCard study={study} results={[result("r1", "tp-initial", "6.8", true), result("r2", "tp-3mo", "6.7", true), result("r3", "tp-3mo", "6.9", false)]} failures={[]} />);
    expect(await screen.findByText("2 reviewed results will be sent; 1 not reviewed are left out.")).toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: "Shelf life (days)" }), "730");
    await user.type(screen.getByRole("textbox", { name: "Conclusion" }), "Stable at 25C.");
    bridge.commands.mockResolvedValue({ records: [{ id: "c1", type: "formula_release.stability_result", state: "applied", result: null, lastError: null, payload: { study_id: "stab-1" }, createdAt: "", updatedAt: "" }], source: "server", fetchedAt: 2 });
    await user.click(screen.getByRole("button", { name: "Send study to ERP" }));
    const sent = bridge.queue.mock.calls[0]![0] as { type: string; payload: Record<string, any> };
    expect(sent.type).toBe("formula_release.stability_result");
    expect(sent.payload).toMatchObject({ release_id: RELEASE, study_id: "stab-1", status: "completed", reviewer: { user_id: SUBJECT, display_name: "POVU QA" }, shelf_life_days: 730, conclusion: "Stable at 25C." });
    expect(sent.payload.results).toEqual([
      { condition_code: "25C", time_point_code: "INITIAL", test_code: "PH", value: "6.8", unit: "pH", pass_fail: "pass" },
      { condition_code: "25C", time_point_code: "3MO", test_code: "PH", value: "6.7", unit: "pH", pass_fail: "pass" },
    ]);
    expect(await screen.findByRole("status")).toHaveTextContent("Stored by the ERP with the release.");
  });

  it("explains why an unreleased version's study cannot be sent", async () => {
    bridge.releases.mockResolvedValue({ records: [], source: "server", fetchedAt: 1 });
    render(<StabilityErpCard study={study} results={[result("r1", "tp-initial", "6.8", true)]} failures={[]} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("has not been released to the ERP");
    expect(screen.getByRole("button", { name: "Send study to ERP" })).toBeDisabled();
  });

  it("asks for a company sign-in when the account has no IdP subject", async () => {
    bridge.status.mockResolvedValue({ signedIn: true, user: { id: "u1", companyId: "co", username: "local", displayName: "Local", role: "quality_manager" } });
    render(<StabilityErpCard study={study} results={[]} failures={[]} />);
    expect(await screen.findByText(/Sign in to FormuLab Server with your company account/)).toBeInTheDocument();
  });

  it("sends a changed study as a correction that supersedes the recorded one, and offers nothing when unchanged (contract 1.8.0)", async () => {
    const user = userEvent.setup();
    const reviewed = [result("r1", "tp-initial", "6.8", true), result("r2", "tp-3mo", "6.7", true)];
    // What the ERP recorded first, as the server returns it (jsonb key order).
    const recorded = { shelf_life_days: 730, study_id: "stab-1", release_id: RELEASE, status: "completed", has_open_critical_failure: false, reviewer: { user_id: SUBJECT, display_name: "POVU QA", role: "quality_manager" }, reviewed_at: "2026-12-15T09:00:00Z",
      conditions: [{ code: "25C", label: "25°C / long-term", temperature_c: "25", humidity_percent: "60", light_condition: "none", orientation: "not_applicable" }],
      time_points: [{ code: "INITIAL", days_from_start: 0 }, { code: "3MO", days_from_start: 90 }],
      results: [{ condition_code: "25C", time_point_code: "INITIAL", test_code: "PH", value: "6.8", unit: "pH", pass_fail: "pass" }, { condition_code: "25C", time_point_code: "3MO", test_code: "PH", value: "6.7", unit: "pH", pass_fail: "pass" }] };
    bridge.commands.mockResolvedValue({ records: [{ id: "c1", type: "formula_release.stability_result", state: "applied", result: null, lastError: null, payload: recorded, createdAt: "2026-12-15T10:00:00Z", updatedAt: "" }], source: "server", fetchedAt: 1 });
    render(<StabilityErpCard study={study} results={reviewed} failures={[]} />);
    expect(await screen.findByRole("status")).toHaveTextContent("Stored by the ERP with the release. · study stab-1");
    expect(await screen.findByText("Nothing changed since the ERP recorded it.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Send correction to ERP" })).not.toBeInTheDocument();
    // The shelf life is restated: that is a correction under a new study id.
    const days = screen.getByRole("textbox", { name: "Shelf life (days)" });
    expect(days).toHaveValue("730");
    await user.clear(days);
    await user.type(days, "548");
    await user.click(screen.getByRole("button", { name: "Send correction to ERP" }));
    expect(bridge.queue.mock.calls[0]![0]).toMatchObject({ type: "formula_release.stability_result", payload: { study_id: "stab-1.r2", supersedes_study_id: "stab-1", shelf_life_days: 548, release_id: RELEASE } });
  });

  it("sends a refused study again under the same ids", async () => {
    const user = userEvent.setup();
    bridge.commands.mockResolvedValue({ records: [{ id: "c1", type: "formula_release.stability_result", state: "rejected", result: null, lastError: "superseded study unknown", payload: { study_id: "stab-1.r2", supersedes_study_id: "stab-1" }, createdAt: "1", updatedAt: "" }], source: "server", fetchedAt: 1 });
    render(<StabilityErpCard study={study} results={[result("r1", "tp-initial", "6.8", true)]} failures={[]} />);
    expect(await screen.findByRole("status")).toHaveTextContent("Refused by the ERP · study stab-1.r2 · superseded study unknown");
    await user.click(screen.getByRole("button", { name: "Send again" }));
    expect(bridge.queue.mock.calls[0]![0]).toMatchObject({ payload: { study_id: "stab-1.r2", supersedes_study_id: "stab-1" } });
  });
});
