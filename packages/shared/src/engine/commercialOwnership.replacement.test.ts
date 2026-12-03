import { describe, expect, it } from "vitest";
import { verifiedReplacements } from "./commercialOwnership";

// ECO-03.009 — local editing retires only after a verified synchronized replacement.
const now = new Date("2026-12-03T12:00:00Z");
const entities = [{ entity: "supplier", active: 12 }, { entity: "supplier_price", active: 40 }, { entity: "fx_rate", active: 0 }, { entity: "packaging_item", active: 3 }];

describe("verifiedReplacements", () => {
  it("retires collections whose ERP entity has records after a fresh, error-free sync", () => {
    expect(verifiedReplacements({ state: { last_success_at: "2026-12-03T11:00:00Z" }, entities }, now)).toEqual(["suppliers", "material_prices", "packaging_components"]);
  });
  it("keeps local editing when the sync is stale, failing, or never happened", () => {
    expect(verifiedReplacements({ state: { last_success_at: "2026-12-01T11:00:00Z" }, entities }, now)).toEqual([]);
    expect(verifiedReplacements({ state: { last_success_at: "2026-12-03T11:00:00Z", last_error_at: "2026-12-03T11:30:00Z" }, entities }, now)).toEqual([]);
    expect(verifiedReplacements({ state: null, entities }, now)).toEqual([]);
    expect(verifiedReplacements({}, now)).toEqual([]);
  });
});
