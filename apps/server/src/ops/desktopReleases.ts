/**
 * ECO-03.010 — FormuLab Server publishes desktop releases to its own workstations, so updates work where
 * GitHub is blocked. `FORMULAB_DESKTOP_RELEASES_DIR` holds the installers and a `latest.json`
 * ({ version, name?, notes?, publishedAt?, files: [file names] }). The metadata is served in the shape of
 * GitHub's "latest release" answer, which the desktop's update check already reads; installers are served
 * with their SHA-256 so an administrator or deployment tool can verify them.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";

export interface DesktopRelease {
  version: string;
  name?: string;
  notes?: string;
  publishedAt?: string;
  files: string[];
}

const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._ -]{0,200}$/;
const shaCache = new Map<string, { mtime: number; sha: string }>();

function sha256Of(path: string) {
  const st = statSync(path);
  const hit = shaCache.get(path);
  if (hit && hit.mtime === st.mtimeMs) return hit.sha;
  const sha = createHash("sha256").update(readFileSync(path)).digest("hex");
  shaCache.set(path, { mtime: st.mtimeMs, sha });
  return sha;
}

export function latestDesktopRelease(dir: string, publicUrl: string) {
  const manifest = JSON.parse(readFileSync(join(dir, "latest.json"), "utf8")) as DesktopRelease;
  if (!/^\d+\.\d+\.\d+/.test(manifest.version ?? "")) throw new Error("latest.json has no valid version");
  const files = (manifest.files ?? []).filter((f) => SAFE_NAME.test(f) && basename(f) === f && existsSync(join(dir, f)));
  const url = (f: string) => `${publicUrl.replace(/\/$/, "")}/v1/updates/desktop/files/${encodeURIComponent(f)}`;
  return {
    tag_name: `v${manifest.version.replace(/^v/, "")}`,
    name: manifest.name ?? `FormuLab ${manifest.version}`,
    html_url: files[0] ? url(files[0]) : `${publicUrl.replace(/\/$/, "")}/v1/updates/desktop/latest`,
    published_at: manifest.publishedAt ?? null,
    body: manifest.notes ?? null,
    assets: files.map((f) => ({ name: f, browser_download_url: url(f), size: statSync(join(dir, f)).size, sha256: sha256Of(join(dir, f)) })),
  };
}

/** The installer file, or undefined for anything not listed in latest.json. */
export function desktopReleaseFile(dir: string, name: string) {
  const manifest = JSON.parse(readFileSync(join(dir, "latest.json"), "utf8")) as DesktopRelease;
  if (!SAFE_NAME.test(name) || basename(name) !== name || !(manifest.files ?? []).includes(name)) return undefined;
  const path = join(dir, name);
  if (!existsSync(path)) return undefined;
  return { path, size: statSync(path).size, sha256: sha256Of(path) };
}
