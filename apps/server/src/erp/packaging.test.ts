import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTempPostgres, type TempPostgres } from "../db/testPostgres";
import { migrate } from "../db/migrate";
import { RecordStore } from "../db/stores";
import { packagingChanges } from "./packaging";

// ECO-03.008 — packaging changes from the ERP feed and their impact (synthetic POVU data).
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
let pg: TempPostgres | undefined;
beforeAll(async () => {
  pg = await startTempPostgres();
  if (!pg) return;
  await migrate(pg.pool);
  const hist = (record: number, version: number, seq: number, data: Record<string, unknown>) =>
    pg!.pool.query("INSERT INTO erp_projection_history (company_id, entity, record_id, version, sequence, op, data, committed_at) VALUES ('co','packaging_item',$1,$2,$3,'upsert',$4,now())", [uuid(record), version, seq, JSON.stringify(data)]);
  await hist(10, 1, 1, { code: "PK-BOTTLE-500", description: "HDPE bottle 500 mL", weight_kg: "0.031" });
  await hist(10, 2, 5, { code: "PK-BOTTLE-500", description: "PCR-HDPE 30% bottle 500 mL", weight_kg: "0.031" });
  await hist(11, 1, 2, { code: "PK-UNLINKED" });
  await hist(11, 2, 6, { code: "PK-UNLINKED", weight_kg: "0.01" });
  await pg.pool.query("INSERT INTO erp_projections (company_id, entity, record_id, version, sequence, op, data, committed_at) VALUES ('co','crosswalk',$1,1,3,'upsert',$2,now())", [
    uuid(90), JSON.stringify({ entity: "packaging_item", erp_id: uuid(10), erp_code: "PK-BOTTLE-500", system: "formulab", external_id: "BOTTLE-500", status: "active" }),
  ]);
  const r = new RecordStore(pg.pool, "co");
  await r.put("packaging_boms", "BOM-500", { code: "BOM-500", skuCode: "SKU-500", lines: [{ componentCode: "BOTTLE-500" }, { componentCode: "CAP-28" }] }, "seed");
  await r.put("packaging_boms", "BOM-1L", { code: "BOM-1L", skuCode: "SKU-1L", lines: [{ componentCode: "BOTTLE-1L" }] }, "seed");
  await r.put("stability_studies", "ST-1", { id: "st-1", code: "ST-1", status: "completed", packagingSkuCode: "SKU-500", packagingSnapshot: { lines: [{ componentCode: "BOTTLE-500" }, { componentCode: "CAP-28" }] } }, "seed");
  await r.put("product_claims", "CL-1", { id: "cl-1", claimCode: "CL-1", claimCategory: "eco", status: "supported", packagingSkuCode: "SKU-500", formulaVersionId: "v1" }, "seed");
}, 120_000);
afterAll(async () => {
  await pg?.stop();
}, 60_000);

describe("packaging changes through the ERP", () => {
  it("maps a changed ERP packaging item to the SKUs using it and flags stability and claims", async () => {
    if (!pg) throw new Error("PostgreSQL binaries not found (set FORMULAB_PG_BIN).");
    const out = await packagingChanges(pg.pool, "co");
    expect(out.changes).toEqual([expect.objectContaining({ componentCode: "BOTTLE-500", erpItem: { id: uuid(10), code: "PK-BOTTLE-500", version: 2 }, changedFields: [{ field: "description", before: "HDPE bottle 500 mL", after: "PCR-HDPE 30% bottle 500 mL" }] })]);
    expect(out.unlinked).toEqual([{ erpItem: { id: uuid(11), code: "PK-UNLINKED", version: 2 }, version: 2 }]);
    expect(out.impacts).toHaveLength(1);
    expect(out.impacts[0].packagingSkuCode).toBe("SKU-500");
    expect(out.impacts[0].flags.map((f) => [f.kind, f.subjectId])).toEqual([["stability_evidence_in_changed_pack", "st-1"], ["no_stability_in_current_pack", undefined], ["claim_recheck", "cl-1"]]);
    expect((await packagingChanges(pg.pool, "co", 6)).changes).toEqual([]);
  });
});
