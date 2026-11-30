import { beforeEach, describe, expect, it, vi } from "vitest";
import { computeVersionContentHash, formulationVersionSchema, type FormulationVersion } from "@formulab/shared";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("./tauri", () => ({ isTauri: true }));
vi.mock("./sessionToken", () => ({ currentSessionToken: () => "token" }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

import { readFormulation, saveFormulationVersion } from "./formulations";

const version = (): FormulationVersion =>
  formulationVersionSchema.parse({
    schemaVersion: "1.0", id: "v1", formulationId: "f1", versionNumber: 1, createdAt: "2026-11-30T00:00:00Z",
    lines: [{ id: "l1", lineNumber: 1, phase: "A", displayName: "Water", percent: "100", isQsToHundred: true, functions: [],
      provenance: { origin: "chemist_override", evidenceClaimIds: [] } }],
  });

describe("formulation version content hash in the desktop save/read path (ECO-01.005)", () => {
  beforeEach(() => invoke.mockReset());

  it("stamps every saved version with the digest of its content", async () => {
    invoke.mockImplementation(async (_cmd: string, args?: { version?: FormulationVersion }) => args?.version);
    const saved = await saveFormulationVersion(version());
    expect(saved.contentHash?.digest).toBe((await computeVersionContentHash(version())).digest);
  });

  it("refuses a version whose supplied digest does not match its lines", async () => {
    const v = version();
    v.contentHash = { ...(await computeVersionContentHash(v)), digest: "0".repeat(64) };
    await expect(saveFormulationVersion(v)).rejects.toThrow(/does not match/);
    expect(invoke).not.toHaveBeenCalled();
  });

  it("refuses to read a stored version altered after it was saved", async () => {
    const v = version();
    v.contentHash = await computeVersionContentHash(v);
    v.lines[0] = { ...v.lines[0]!, percent: "99" };
    invoke.mockResolvedValue({ formulation: { id: "f1" }, versions: [v] });
    await expect(readFormulation("f1")).rejects.toThrow(/recorded content hash/);
  });
});
