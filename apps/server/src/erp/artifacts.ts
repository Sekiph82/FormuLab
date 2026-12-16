/**
 * ECO-03.005 — the approved SDS travels to the ERP as a release artifact (contract v1 `artifact`, kind
 * "sds"): rendered to PDF deterministically from the approved review, announced with its SHA-256 and
 * size (`artifact_upload_request`), uploaded once to the single-use signed URL unless the ERP already
 * holds that digest, and remembered for the formula release (ECO-03.007).
 */
import { createHash } from "node:crypto";
import type { Pool } from "pg";
import { PDFDocument, StandardFonts, type PDFFont } from "pdf-lib";
import { hazardSummary, selectReleasableSds, type GhsReviewRecord, type SdsReviewRecord } from "@formulab/shared";
import type { ErpClient } from "./client";
import { StoreError } from "../db/stores";

export interface Artifact {
  artifact_id: string;
  media_type: "application/pdf";
  byte_size: number;
  content_sha256: string;
  file_name: string;
  kind: "sds";
  /** Contract 1.7.0: the SDS PDF is rendered in English; its revision date is the approved review's date. */
  language?: string;
  revision_date?: string;
}

/** Characters the standard PDF font cannot draw are written out, never dropped silently. */
function drawable(font: PDFFont, text: string) {
  const mapped = text.replace(/≥/g, ">=").replace(/≤/g, "<=").replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
  let out = "";
  for (const ch of mapped) {
    try {
      font.encodeText(ch);
      out += ch;
    } catch {
      out += `[U+${ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}]`;
    }
  }
  return out;
}

/** Same approved review → byte-identical PDF (fixed dates, no random ids). */
export async function renderSdsPdf(sds: SdsReviewRecord): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const when = new Date(sds.reviewedAt ?? "2000-01-01T00:00:00Z");
  const d = sds.document as { productName?: string; sections?: Array<{ number: number; title: string; text: string }> };
  doc.setTitle(`Safety Data Sheet — ${d.productName ?? sds.formulationId}`);
  doc.setProducer("FormuLab");
  doc.setCreator("FormuLab");
  doc.setCreationDate(when);
  doc.setModificationDate(when);
  const [W, H, M, size, lead] = [595.28, 841.89, 50, 9.5, 12.5];
  let page = doc.addPage([W, H]);
  let y = H - M;
  const line = (text: string, f = font, s = size) => {
    if (y < M) {
      page = doc.addPage([W, H]);
      y = H - M;
    }
    page.drawText(text, { x: M, y, size: s, font: f });
    y -= s === size ? lead : s + 6;
  };
  const wrap = (text: string, f = font) => {
    for (const para of drawable(f, text).split(/\r?\n/)) {
      let cur = "";
      for (const word of para.split(" ")) {
        const next = cur ? `${cur} ${word}` : word;
        if (f.widthOfTextAtSize(next, size) > W - 2 * M && cur) {
          line(cur, f);
          cur = word;
        } else cur = next;
      }
      line(cur, f);
    }
  };
  line(drawable(bold, `Safety Data Sheet — ${d.productName ?? sds.formulationId}`), bold, 14);
  wrap(`Formulation ${sds.formulationId}, version ${sds.versionId}. Revision date ${when.toISOString().slice(0, 10)}. Approved by ${sds.reviewerName ?? "(not recorded)"}${sds.reviewerRole ? ` (${sds.reviewerRole})` : ""}. Document digest ${sds.documentDigest ?? "(none)"}.`);
  y -= 6;
  for (const s of d.sections ?? []) {
    line(drawable(bold, `${s.number}. ${s.title}`), bold, 11);
    wrap(s.text || "(not stated)");
    y -= 4;
  }
  return doc.save({ useObjectStreams: false });
}

const sha256 = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

export class ErpArtifacts {
  constructor(private readonly pool: Pool, private readonly companyId: string, private readonly client?: ErpClient) {}

  /** Render, upload (or reuse) and remember the approved SDS of a version. */
  async publishSds(versionId: string, actor: string) {
    const rows = await this.pool.query("SELECT collection, body FROM records WHERE company_id=$1 AND collection IN ('sds_reviews','ghs_classification_reviews') AND body->>'versionId'=$2", [this.companyId, versionId]);
    const sdsReviews = rows.rows.filter((r) => r.collection === "sds_reviews").map((r) => r.body as SdsReviewRecord);
    const ghsReviews = rows.rows.filter((r) => r.collection === "ghs_classification_reviews").map((r) => r.body as GhsReviewRecord);
    const pick = selectReleasableSds(versionId, sdsReviews, ghsReviews);
    if (!pick.ok) throw new StoreError("sds_not_releasable", pick.reason);
    if (!this.client) throw new StoreError("erp_not_connected", "This FormuLab company is not connected to the ERP.");
    const pdf = await renderSdsPdf(pick.sds);
    const digest = sha256(pdf);
    const meta = { language: "en", ...(/^\d{4}-\d{2}-\d{2}/.test(pick.sds.reviewedAt ?? "") ? { revision_date: pick.sds.reviewedAt!.slice(0, 10) } : {}) };
    const known = await this.pool.query("SELECT artifact FROM erp_artifacts WHERE company_id=$1 AND content_sha256=$2", [this.companyId, digest]);
    if (known.rowCount) return { artifact: { ...(known.rows[0].artifact as Artifact), ...meta }, hazardSummary: hazardSummary(pick.ghs, pick.sds), uploaded: false };
    const fileName = `SDS-${pick.sds.formulationId}-${versionId}.pdf`.replace(/[^A-Za-z0-9._-]/g, "_");
    const request = { content_sha256: digest, byte_size: pdf.byteLength, media_type: "application/pdf", file_name: fileName, kind: "sds" };
    const res = await this.client.request("POST", "/api/v1/ecosystem/artifacts/upload-requests", request);
    if (res.status !== 200 && res.status !== 201) throw new StoreError("erp_refused", `ERP refused the SDS upload request (${res.status}${res.body?.code ? ` ${res.body.code}` : ""}).`);
    const grant = res.body as { artifact_id: string; upload_url?: string; already_stored?: boolean };
    let uploaded = false;
    if (!grant.already_stored) {
      const url = new URL(grant.upload_url ?? "");
      const loopback = url.hostname === "127.0.0.1" || url.hostname === "localhost";
      if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) throw new StoreError("erp_refused", "The ERP upload link is not https.");
      const put = await fetch(url, { method: "PUT", headers: { "content-type": "application/pdf", "content-length": String(pdf.byteLength) }, body: pdf, redirect: "error", signal: AbortSignal.timeout(120_000) }).catch(() => {
        throw new StoreError("erp_refused", `ERP storage at ${url.host} could not be reached for the SDS upload.`);
      });
      if (!put.ok) throw new StoreError("erp_refused", `ERP storage refused the SDS file (${put.status}).`);
      uploaded = true;
    }
    const artifact: Artifact = { artifact_id: grant.artifact_id, media_type: "application/pdf", byte_size: pdf.byteLength, content_sha256: digest, file_name: fileName, kind: "sds", ...meta };
    await this.pool.query(
      "INSERT INTO erp_artifacts (company_id, content_sha256, kind, version_id, artifact, uploaded_by) VALUES ($1,$2,'sds',$3,$4,$5) ON CONFLICT DO NOTHING",
      [this.companyId, digest, versionId, JSON.stringify(artifact), actor],
    );
    return { artifact, hazardSummary: hazardSummary(pick.ghs, pick.sds), uploaded };
  }

  /** Artifacts already in ERP storage for a version (used by the release package). */
  async forVersion(versionId: string) {
    const r = await this.pool.query("SELECT artifact FROM erp_artifacts WHERE company_id=$1 AND version_id=$2 ORDER BY uploaded_at", [this.companyId, versionId]);
    return r.rows.map((x) => x.artifact as Artifact);
  }
}
