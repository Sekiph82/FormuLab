/**
 * ECO-03.008 — packaging changes seen through the ERP feed, with their impact on stability evidence and
 * claims. PackLab's approved revisions reach FormuLab only as ERP `packaging_item` versions (contract v1
 * has no packaging-spec entity in the feed); each new version of a crosswalked item is compared with the
 * previous one and mapped to the FormuLab packaging SKUs whose packaging BOM uses that component.
 */
import type { Pool } from "pg";
import { changedFields, packagingImpact, type ImpactClaim, type ImpactStudy, type PackagingChange } from "@formulab/shared";

export async function packagingChanges(pool: Pool, companyId: string, sinceSequence = 0) {
  const versions = await pool.query(
    `SELECT h.record_id, h.version, h.sequence, h.op, h.data, h.committed_at,
            (SELECT p.data FROM erp_projection_history p WHERE p.company_id=h.company_id AND p.entity=h.entity AND p.record_id=h.record_id AND p.version < h.version ORDER BY p.version DESC LIMIT 1) AS previous
       FROM erp_projection_history h
      WHERE h.company_id=$1 AND h.entity='packaging_item' AND h.version > 1 AND h.sequence > $2
      ORDER BY h.sequence`,
    [companyId, sinceSequence],
  );
  const xw = await pool.query(
    `SELECT data FROM erp_projections WHERE company_id=$1 AND entity='crosswalk' AND op='upsert'
       AND data->>'entity'='packaging_item' AND data->>'system'='formulab' AND data->>'status'='active'`,
    [companyId],
  );
  const componentOf = new Map(xw.rows.map((r) => [r.data.erp_id as string, r.data.external_id as string]));
  const changes: Array<PackagingChange & { sequence: number; committedAt: string; op: string }> = [];
  const unlinked: Array<{ erpItem: { id: string; code?: string }; version: number }> = [];
  for (const v of versions.rows) {
    const component = componentOf.get(v.record_id);
    const erpItem = { id: v.record_id as string, code: (v.data?.code ?? v.previous?.code) as string, version: v.version as number };
    if (!component) {
      unlinked.push({ erpItem, version: v.version });
      continue;
    }
    changes.push({ componentCode: component, erpItem, changedFields: changedFields(v.previous, v.data), sequence: Number(v.sequence), committedAt: (v.committed_at as Date).toISOString(), op: v.op });
  }
  const collection = async (name: string) => (await pool.query("SELECT body FROM records WHERE company_id=$1 AND collection=$2", [companyId, name])).rows.map((r) => r.body);
  const boms = (await collection("packaging_boms")) as Array<{ skuCode: string; lines?: Array<{ componentCode: string }> }>;
  const studies = (await collection("stability_studies")) as ImpactStudy[];
  const claims = (await collection("product_claims")) as ImpactClaim[];
  const changed = new Set(changes.map((c) => c.componentCode));
  const impacts = boms
    .filter((b) => (b.lines ?? []).some((l) => changed.has(l.componentCode)))
    .map((b) => {
      const components = (b.lines ?? []).map((l) => l.componentCode);
      const relevant = changes.filter((c) => components.includes(c.componentCode));
      return { packagingSkuCode: b.skuCode, flags: packagingImpact({ packagingSkuCode: b.skuCode, currentComponents: components, changes: relevant, studies, claims }) };
    });
  return { changes, unlinked, impacts };
}
