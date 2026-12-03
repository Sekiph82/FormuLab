/**
 * ECO-02.002 — job executors. Python engines run as child processes with the same one-JSON-in,
 * one-JSON-out contract the desktop's Rust bridge uses; TypeScript engines run in-process. No engine
 * logic is duplicated here.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { DEFAULT_SUBSTITUTION_WEIGHTS, VERSION_CONTENT_SCOPE, checkScaleUp, classifyFormulationGhs, evaluateCompatibility, scoreCandidate, summarizeCompatibilityFindings, validateJobInput } from "@formulab/shared";
import type { EngineIdentity } from "./types";

export interface ExecutionContext {
  signal: AbortSignal;
  progress: (message: string) => void;
}

export interface Executor {
  kind: string;
  timeoutMs: number;
  run(input: unknown, ctx: ExecutionContext): Promise<unknown>;
  identity(): EngineIdentity;
}

export class JobInputError extends Error {}

export interface PythonEngineConfig {
  /** Interpreter built from apps/server/python/requirements.lock (never installs packages itself). */
  python: string;
  /** Repository root holding runtime/. */
  repoRoot: string;
  pythonLockSha256?: string;
}

const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

/** Run one Python script: JSON on stdin, JSON on stdout, stderr lines reported as progress. */
export function runPythonScript(cfg: PythonEngineConfig, script: string, input: unknown, ctx: ExecutionContext): Promise<unknown> {
  return new Promise((resolve, reject) => {
    if (ctx.signal.aborted) return reject(new Error("cancelled"));
    const child = spawn(cfg.python, ["-I", join(cfg.repoRoot, script)], { cwd: cfg.repoRoot, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    const out: Buffer[] = [];
    let size = 0;
    let errTail = "";
    const onAbort = () => child.kill();
    ctx.signal.addEventListener("abort", onAbort, { once: true });
    child.stdout.on("data", (b: Buffer) => {
      size += b.length;
      if (size > MAX_OUTPUT_BYTES) child.kill();
      else out.push(b);
    });
    child.stderr.on("data", (b: Buffer) => {
      const text = errTail + b.toString("utf8");
      const lines = text.split(/\r?\n/);
      errTail = lines.pop() ?? "";
      for (const l of lines) if (l.trim()) ctx.progress(l.trim());
    });
    child.on("error", (e) => reject(e));
    child.on("close", (code) => {
      ctx.signal.removeEventListener("abort", onAbort);
      if (errTail.trim()) ctx.progress(errTail.trim());
      if (ctx.signal.aborted) return reject(new Error("cancelled"));
      if (size > MAX_OUTPUT_BYTES) return reject(new Error("engine output exceeded the size limit"));
      const text = Buffer.concat(out).toString("utf8");
      try {
        const parsed = JSON.parse(text);
        if (code !== 0 && !(parsed && typeof parsed === "object")) return reject(new Error(`engine exited with code ${code}`));
        resolve(parsed);
      } catch {
        reject(new Error(`engine exited with code ${code} without a JSON answer`));
      }
    });
    child.stdin.end(JSON.stringify(input));
  });
}

function pythonExecutor(cfg: PythonEngineConfig, kind: string, script: string, timeoutMs: number, prepare: (input: unknown) => unknown): Executor {
  const scriptSha256 = (() => {
    try {
      return createHash("sha256").update(readFileSync(join(cfg.repoRoot, script))).digest("hex");
    } catch {
      return undefined;
    }
  })();
  return {
    kind,
    timeoutMs,
    run: (input, ctx) => runPythonScript(cfg, script, prepare(input), ctx),
    identity: () => ({ kind, script, scriptSha256, pythonLockSha256: cfg.pythonLockSha256, sharedScope: VERSION_CONTENT_SCOPE }),
  };
}

const object = (input: unknown, kind: string): Record<string, unknown> => {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new JobInputError(`${kind} needs a JSON object input`);
  return input as Record<string, unknown>;
};

/** Paths are chosen by the server, never by the caller. */
const PATH_KEYS = ["library_dir", "formulas_dir", "materials_dir", "sessions_dir", "out_dir"];

export function defaultExecutors(cfg: PythonEngineConfig & { dataDirs: Record<string, string> }): Executor[] {
  const ts = (kind: string, fn: (input: Record<string, unknown>) => unknown): Executor => ({
    kind,
    timeoutMs: 60_000,
    run: async (input) => {
      const check = validateJobInput(kind, input);
      if (!check.ok) throw new JobInputError(`${kind} input: ${check.issues.join("; ")}`);
      return fn(object(input, kind));
    },
    identity: () => ({ kind, sharedScope: VERSION_CONTENT_SCOPE }),
  });
  return [
    pythonExecutor(cfg, "optimize.advanced", "runtime/formulation/advanced_optimizer.py", 10 * 60_000, (i) => object(i, "optimize.advanced")),
    pythonExecutor(cfg, "discover.formulation", "runtime/pipeline/run_cli.py", 30 * 60_000, (i) => {
      const req = object(i, "discover.formulation");
      const supplied = PATH_KEYS.filter((k) => k in req);
      if (supplied.length) throw new JobInputError(`discover.formulation does not accept ${supplied.join(", ")}; the server sets data locations`);
      for (const [k, v] of Object.entries(cfg.dataDirs)) {
        if (!isAbsolute(v)) throw new Error(`server data directory ${k} must be an absolute path`);
        req[k] = v;
      }
      return req;
    }),
    ts("check.scale_up", (i) => checkScaleUp(i as never)),
    ts("check.ghs", (i) => {
      return classifyFormulationGhs(i.lines as never, i.materials as never, i.hazards as never);
    }),
    ts("check.compatibility", (i) => {
      const findings = evaluateCompatibility(i.lines as never, i.rules as never, i.context as never);
      return { findings, summary: summarizeCompatibilityFindings(findings) };
    }),
    ts("rank.substitution", (i) => {
      const weights = (i.weights as Record<string, number> | undefined) ?? DEFAULT_SUBSTITUTION_WEIGHTS;
      const ranked = (i.candidates as Array<{ materialCode: string; name: string }>).map((c) => ({ materialCode: c.materialCode, name: c.name, ...scoreCandidate(i.target as never, c as never, weights) }));
      return { candidates: ranked.sort((a, b) => b.totalScore - a.totalScore || a.materialCode.localeCompare(b.materialCode)) };
    }),
  ];
}
