#!/usr/bin/env node
/**
 * ECO-02.009 — offline ("GitHub-blocked") installation bundle for FormuLab Server.
 *
 *   pnpm --filter @formulab/server build
 *   node apps/server/scripts/pack-offline.mjs [--with-image]
 *
 * Writes apps/server/release/formulab-server-<version>-offline/ with everything a site without GitHub,
 * npm or PyPI access needs: the server bundle and migrations, the Python engines, the hash-locked
 * Python wheels, the deployment files, install scripts, optionally the container image (docker save),
 * and SHA256SUMS over every file.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const serverDir = resolve(here, "..");
const repo = resolve(serverDir, "../..");
const version = JSON.parse(readFileSync(join(serverDir, "package.json"), "utf8")).version;
const out = join(serverDir, "release", `formulab-server-${version}-offline`);
const python = process.env.FORMULAB_PYTHON ?? "python";

if (!existsSync(join(serverDir, "dist", "server.mjs"))) throw new Error("build the server first: pnpm --filter @formulab/server build");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const copy = (from, to, filter) => cpSync(join(repo, from), join(out, to), { recursive: true, filter });
const noTests = (src) => !/[\\/]__pycache__([\\/]|$)/.test(src) && !/[\\/]test_[^\\/]*\.py$/.test(src);
copy("apps/server/dist", "server");
copy("runtime/formulation", "runtime/formulation", noTests);
copy("runtime/pipeline", "runtime/pipeline", noTests);
copy("apps/server/python/requirements.lock", "python/requirements.lock");
copy("deploy/server/docker-compose.yml", "deploy/docker-compose.yml");
copy("deploy/server/Caddyfile", "deploy/Caddyfile");
copy("deploy/server/server.env.example", "deploy/server.env.example");
copy("apps/server/Dockerfile", "deploy/Dockerfile");
copy("deploy/desktop/enterprise.example.json", "desktop/enterprise.example.json");

// Wheels exactly as locked (hash-checked by pip on download and again on install).
execFileSync(python, ["-m", "pip", "download", "--disable-pip-version-check", "--require-hashes", "--no-deps", "--only-binary=:all:", "-d", join(out, "python", "wheels"), "-r", join(out, "python", "requirements.lock")], { stdio: "inherit" });

if (process.argv.includes("--with-image")) {
  execFileSync("docker", ["image", "save", "-o", join(out, `formulab-server-${version}.image.tar`), `formulab-server:${version}`], { stdio: "inherit" });
}

writeFileSync(join(out, "install.ps1"), `# FormuLab Server ${version} — offline install on Windows without Docker. Needs Node.js >= 22 and Python 3.11+.
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
python -m venv "$root\\venv"
& "$root\\venv\\Scripts\\python.exe" -m pip install --no-index --find-links "$root\\python\\wheels" --require-hashes --no-deps -r "$root\\python\\requirements.lock"
@"
\`$env:FORMULAB_REPO_ROOT = "$root"
\`$env:FORMULAB_PYTHON = "$root\\venv\\Scripts\\python.exe"
\`$env:FORMULAB_PYTHON_LOCK = "$root\\python\\requirements.lock"
# Set DATABASE_URL (and FORMULAB_SERVER_HOST for other computers, behind a TLS proxy) before starting.
node "$root\\server\\server.mjs" @args
"@ | Set-Content -Encoding utf8 "$root\\start.ps1"
Write-Host "Installed. Set DATABASE_URL, then run start.ps1 (create-user, backup and restore are start.ps1 arguments)."
`);
writeFileSync(join(out, "install.sh"), `#!/bin/sh
# FormuLab Server ${version} — offline install on Linux. With Docker: docker load -i formulab-server-${version}.image.tar,
# then use deploy/docker-compose.yml. Without Docker: needs Node.js >= 22 and Python 3.11+.
set -eu
root=$(cd "$(dirname "$0")" && pwd)
python3 -m venv "$root/venv"
"$root/venv/bin/pip" install --no-index --find-links "$root/python/wheels" --require-hashes --no-deps -r "$root/python/requirements.lock"
cat > "$root/start.sh" <<START
#!/bin/sh
export FORMULAB_REPO_ROOT="$root" FORMULAB_PYTHON="$root/venv/bin/python" FORMULAB_PYTHON_LOCK="$root/python/requirements.lock"
exec node "$root/server/server.mjs" "\\$@"
START
chmod +x "$root/start.sh"
echo "Installed. Set DATABASE_URL, then run start.sh (create-user, backup and restore are start.sh arguments)."
`);

const files = [];
const walk = (d) => {
  for (const name of readdirSync(d)) {
    const p = join(d, name);
    if (statSync(p).isDirectory()) walk(p);
    else files.push(p);
  }
};
walk(out);
const sums = files
  .map((f) => `${createHash("sha256").update(readFileSync(f)).digest("hex")}  ${relative(out, f).replaceAll("\\", "/")}`)
  .sort((a, b) => a.slice(66).localeCompare(b.slice(66)))
  .join("\n");
writeFileSync(join(out, "SHA256SUMS"), sums + "\n");
console.log(`offline bundle: ${out} (${files.length} files)`);
