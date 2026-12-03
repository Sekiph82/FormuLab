import { afterEach, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createApp } from "./app";

const LOCK = resolve(__dirname, "../python/requirements.lock");
let server: Server | undefined;
afterEach(() => server?.close());

async function start(lock?: string) {
  server = createApp({ pythonLockPath: lock });
  await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
  return `http://127.0.0.1:${(server!.address() as AddressInfo).port}`;
}

describe("ECO-02.001 server skeleton", () => {
  it("reports health with the shared engine contract and the pinned Python lock digest", async () => {
    const base = await start(LOCK);
    const res = await fetch(`${base}/health`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { pythonLockSha256: string | null };
    expect(body).toMatchObject({ status: "ok", service: "formulab-server", engines: { versionContentScope: "formulab.version-content.v1" } });
    expect(body.pythonLockSha256).toBe(createHash("sha256").update(readFileSync(LOCK)).digest("hex"));
    expect((await fetch(`${base}/nope`)).status).toBe(404);
  });

  it("reports an unreadable lock as absent rather than guessing", async () => {
    const base = await start(join(__dirname, "missing.lock"));
    expect(((await (await fetch(`${base}/health`)).json()) as { pythonLockSha256: unknown }).pythonLockSha256).toBeNull();
  });

  it("pins every Python dependency with hashes and never installs packages at runtime", () => {
    const lock = readFileSync(LOCK, "utf8");
    const pins = lock.split(/\r?\n/).filter((l) => /^[a-z0-9_.-]+==/i.test(l));
    expect(pins.length).toBeGreaterThan(0);
    for (const pin of pins) expect(lock.slice(lock.indexOf(pin))).toMatch(/--hash=sha256:[0-9a-f]{64}/);
    const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]));
    for (const f of files(__dirname)) {
      if (f.endsWith(".test.ts")) continue;
      expect(readFileSync(f, "utf8"), f).not.toMatch(/pip install|uv pip|ensurepip/);
    }
  });

  it("pins exact versions in package.json", () => {
    const pkg = JSON.parse(readFileSync(resolve(__dirname, "../package.json"), "utf8"));
    for (const [name, v] of Object.entries({ ...pkg.dependencies, ...pkg.devDependencies }) as Array<[string, string]>) {
      expect(v, name).toMatch(/^(workspace:\*|\d+\.\d+\.\d+)$/);
    }
  });
});
