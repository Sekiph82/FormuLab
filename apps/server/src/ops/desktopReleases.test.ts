import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createApp } from "../app";

// ECO-03.010 — desktop updates from FormuLab Server where GitHub is blocked.
let dir = "";
let app: Server;
let base = "";
const installer = Buffer.from("not a real installer (test bytes)");
beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "formulab-releases-"));
  writeFileSync(join(dir, "FormuLab_0.9.0_x64_en-US.msi"), installer);
  writeFileSync(join(dir, "secret.txt"), "not listed");
  writeFileSync(join(dir, "latest.json"), JSON.stringify({ version: "0.9.0", notes: "Company build.", publishedAt: "2026-12-03T00:00:00Z", files: ["FormuLab_0.9.0_x64_en-US.msi", "../etc/passwd", "missing.msi"] }));
  app = createApp({ desktopReleases: { dir, publicUrl: "https://formulab.example.com" } });
  await new Promise<void>((r) => app.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
});
afterAll(() => {
  app.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("desktop releases from the server", () => {
  it("answers in the shape of GitHub's latest-release response, listing only present, safely named files", async () => {
    const latest = (await (await fetch(`${base}/v1/updates/desktop/latest`)).json()) as Record<string, any>;
    const sha = createHash("sha256").update(installer).digest("hex");
    expect(latest).toEqual({
      tag_name: "v0.9.0", name: "FormuLab 0.9.0", published_at: "2026-12-03T00:00:00Z", body: "Company build.",
      html_url: "https://formulab.example.com/v1/updates/desktop/files/FormuLab_0.9.0_x64_en-US.msi",
      assets: [{ name: "FormuLab_0.9.0_x64_en-US.msi", browser_download_url: "https://formulab.example.com/v1/updates/desktop/files/FormuLab_0.9.0_x64_en-US.msi", size: installer.length, sha256: sha }],
    });
  });

  it("serves listed installers with their digest and nothing else", async () => {
    const res = await fetch(`${base}/v1/updates/desktop/files/FormuLab_0.9.0_x64_en-US.msi`);
    const bytes = Buffer.from(await res.arrayBuffer());
    expect(bytes.equals(installer)).toBe(true);
    expect(res.headers.get("x-content-sha256")).toBe(createHash("sha256").update(installer).digest("hex"));
    for (const name of ["secret.txt", "latest.json", "..%2Flatest.json", "missing.msi"]) {
      expect((await fetch(`${base}/v1/updates/desktop/files/${name}`)).status, name).toBe(404);
    }
  });

  it("answers 404 when no release is published", async () => {
    const empty = mkdtempSync(join(tmpdir(), "formulab-releases-empty-"));
    const other = createApp({ desktopReleases: { dir: empty, publicUrl: "https://x.example" } });
    await new Promise<void>((r) => other.listen(0, "127.0.0.1", r));
    const port = (other.address() as AddressInfo).port;
    expect((await fetch(`http://127.0.0.1:${port}/v1/updates/desktop/latest`)).status).toBe(404);
    expect((await fetch(`http://127.0.0.1:${port}/v1/updates/desktop/files/x.msi`)).status).toBe(404);
    other.close();
    rmSync(empty, { recursive: true, force: true });
  });
});
