import { afterEach, describe, expect, it } from "vitest";
import { resolve } from "node:path";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { MemoryJobStore } from "./store";
import { JobRunner } from "./runner";
import { defaultExecutors, runPythonScript, type Executor } from "./executors";
import { sha256Json } from "./digest";
import { createApp } from "../app";

// ECO-02.002 — job runner around the existing engines.
const repoRoot = resolve(__dirname, "../../../..");
const python = process.env.FORMULAB_TEST_PYTHON ?? "python";
const cfg = { python, repoRoot, pythonLockSha256: "lock-digest" };
const fixture = (name: string) => `apps/server/src/jobs/fixtures/${name}`;
const pyExec = (kind: string, script: string, timeoutMs = 20_000): Executor => ({
  kind,
  timeoutMs,
  run: (input, ctx) => runPythonScript(cfg, script, input, ctx),
  identity: () => ({ kind, script, sharedScope: "test" }),
});
const settle = (runner: JobRunner) => runner.tick().then((ps) => Promise.all(ps));

let server: Server | undefined;
afterEach(() => server?.close());

describe("job runner", () => {
  it("runs a Python engine over stdin/stdout, records progress and a versioned result", async () => {
    const store = new MemoryJobStore();
    const runner = new JobRunner(store, [pyExec("echo", fixture("echo.py"))]);
    const job = await store.create("echo", { a: 1 }, "u1");
    expect(job.inputSha256).toBe(sha256Json({ a: 1 }));
    await settle(runner);
    const done = (await store.get(job.id))!;
    expect(done.state).toBe("succeeded");
    expect(done.progress.map((p) => p.message)).toEqual(["step 1 of 2", "step 2 of 2"]);
    expect(done.result).toMatchObject({ output: { status: "ok", echo: { a: 1 } }, engine: { kind: "echo", script: fixture("echo.py") } });
    expect(done.result!.outputSha256).toBe(sha256Json({ status: "ok", echo: { a: 1 } }));
    expect(done.workerId).toBe(runner.workerId);
  });

  it("cancels a running job by stopping its process, and a queued job at once", async () => {
    const store = new MemoryJobStore();
    const runner = new JobRunner(store, [pyExec("slow", fixture("slow.py"))], 1);
    const running = await store.create("slow", {}, "u1");
    const queued = await store.create("slow", {}, "u1");
    const started = Date.now();
    const pending = runner.tick();
    await new Promise((r) => setTimeout(r, 300));
    expect(await runner.cancel(queued.id)).toBe(true);
    expect((await store.get(queued.id))!.state).toBe("cancelled");
    expect(await runner.cancel(running.id)).toBe(true);
    await Promise.all(await pending);
    expect((await store.get(running.id))!.state).toBe("cancelled");
    expect(Date.now() - started).toBeLessThan(10_000);
    expect(await runner.cancel(running.id)).toBe(false);
  });

  it("fails on timeout and on an engine that exits without JSON", async () => {
    const store = new MemoryJobStore();
    const runner = new JobRunner(store, [pyExec("slow", fixture("slow.py"), 500), pyExec("crash", fixture("crash.py"))], 2);
    const slow = await store.create("slow", {}, "u1");
    const crash = await store.create("crash", {}, "u1");
    await settle(runner);
    expect(await store.get(slow.id)).toMatchObject({ state: "failed", error: "timed out" });
    expect(await store.get(crash.id)).toMatchObject({ state: "failed", error: "engine exited with code 3 without a JSON answer" });
    expect((await store.get(crash.id))!.progress.map((p) => p.message)).toEqual(["boom"]);
  });

  it("wires the real engines: script digests recorded, caller-supplied paths refused, TS checks run in-process", async () => {
    const executors = defaultExecutors({ ...cfg, dataDirs: { library_dir: resolve(repoRoot, "data") } });
    expect(executors.map((e) => e.kind)).toEqual(["optimize.advanced", "discover.formulation", "check.scale_up", "check.ghs", "check.compatibility", "rank.substitution"]);
    expect(executors[0].identity()).toMatchObject({ script: "runtime/formulation/advanced_optimizer.py", pythonLockSha256: "lock-digest" });
    expect(executors[0].identity().scriptSha256).toMatch(/^[0-9a-f]{64}$/);

    const store = new MemoryJobStore();
    const runner = new JobRunner(store, executors);
    const sneaky = await store.create("discover.formulation", { brief: {}, library_dir: "C:/Windows" }, "u1");
    const scale = await store.create("check.scale_up", {
      batchKg: "300", densityKgPerL: "1", steps: [],
      line: { code: "L", name: "Line", source: "fixture", equipment: [{ code: "V", name: "Vessel", equipmentType: "mixing_vessel", workingVolumeMinL: "100", workingVolumeMaxL: "450" }] },
    }, "u1");
    await settle(runner);
    await settle(runner);
    expect(await store.get(sneaky.id)).toMatchObject({ state: "failed", error: "discover.formulation does not accept library_dir; the server sets data locations" });
    const scaled = (await store.get(scale.id))!;
    expect(scaled.state).toBe("succeeded");
    expect(scaled.result!.output).toMatchObject({ batchVolumeL: "300", source: "fixture" });
  });
});

describe("real engine", () => {
  it("solves a small problem through runtime/formulation/advanced_optimizer.py (PuLP/CBC)", async () => {
    const val = (v: number) => ({ value: String(v), state: "known" });
    const material = (id: string, price: number, active: number) => ({
      id, materialCode: id.toUpperCase(), name: id.toUpperCase(), price: val(price), activeMatterPercent: val(active),
      stock: val(100), minUsePercent: "0", maxUsePercent: "100",
    });
    const store = new MemoryJobStore();
    const runner = new JobRunner(store, defaultExecutors({ ...cfg, dataDirs: {} }));
    const job = await store.create("optimize.advanced", {
      id: "p1", materials: [material("a", 2, 80), material("b", 1, 20)], batch: { sizeKg: 100 },
      compositionConstraints: [{ id: "t", displayName: "t", constraintType: "total_equals_100", strictness: "hard" }],
      functionalConstraints: [], ratioConstraints: [], conditionalConstraints: [],
      objectiveConfig: { type: "weighted", objectives: [{ metric: "raw_material_cost", direction: "minimize", weight: "1" }] },
      solverConfig: {},
    }, "u1");
    await settle(runner);
    const done = (await store.get(job.id))!;
    expect(done.error).toBeUndefined();
    expect(done.state).toBe("succeeded");
    expect(done.result!.output).toMatchObject({ status: "optimal", totals: { totalPercent: "100.0000" } });
    expect(done.result!.engine.scriptSha256).toMatch(/^[0-9a-f]{64}$/);
  }, 60_000);
});

describe("job HTTP routes", () => {
  it("submits, reads and refuses to cancel a finished job; rejects unknown kinds", async () => {
    const store = new MemoryJobStore();
    const runner = new JobRunner(store, [pyExec("echo", fixture("echo.py"))]);
    server = createApp({ jobs: { storeFor: () => store, runner } });
    await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
    const base = `http://127.0.0.1:${(server!.address() as AddressInfo).port}`;
    const post = (path: string, body?: unknown) => fetch(`${base}${path}`, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });

    expect((await post("/v1/jobs", { kind: "nope" })).status).toBe(400);
    expect((await post("/v1/jobs", "not json{")).status).toBe(400);
    const created = (await (await post("/v1/jobs", { kind: "echo", input: { x: 2 } })).json()) as { id: string; state: string };
    expect(created.state).toBe("queued");
    let job: { state: string; result?: { output: unknown } } = { state: "queued" };
    for (let i = 0; i < 50 && job.state !== "succeeded"; i++) {
      await new Promise((r) => setTimeout(r, 100));
      job = (await (await fetch(`${base}/v1/jobs/${created.id}`)).json()) as typeof job;
    }
    expect(job.result!.output).toEqual({ status: "ok", echo: { x: 2 } });
    expect((await post(`/v1/jobs/${created.id}/cancel`)).status).toBe(409);
    expect((await fetch(`${base}/v1/jobs/00000000-0000-4000-8000-000000000000`)).status).toBe(404);
  });
});
