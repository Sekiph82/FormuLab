/**
 * ECO-02.002 — job runner. Claims queued jobs, runs them with a time limit, reports progress, honours
 * cancellation, and stores versioned results (engine identity, input digest, output digest). Runs with
 * no desktop connected; callers only submit and read.
 */
import { randomUUID } from "node:crypto";
import type { JobStore } from "./store";
import type { Executor } from "./executors";
import { sha256Json } from "./digest";

export class JobRunner {
  readonly workerId = `worker-${randomUUID()}`;
  private readonly executors: Map<string, Executor>;
  private readonly running = new Map<string, AbortController>();
  private timer?: NodeJS.Timeout;
  private liveness?: NodeJS.Timeout;

  constructor(private readonly store: JobStore, executors: Executor[], private readonly concurrency = 2) {
    this.executors = new Map(executors.map((e) => [e.kind, e]));
  }

  kinds() {
    return [...this.executors.keys()];
  }

  start(pollMs = 500, heartbeatMs = 10_000, abandonedAfterSeconds = 120) {
    this.timer ??= setInterval(() => void this.tick(), pollMs);
    this.liveness ??= setInterval(() => void this.keepAlive(abandonedAfterSeconds).catch(() => {}), heartbeatMs);
  }

  /** Heartbeat for this worker's jobs; end jobs of workers that stopped (another process may have died). */
  async keepAlive(abandonedAfterSeconds = 120) {
    await this.store.heartbeat?.(this.workerId, [...this.running.keys()]);
    await this.store.reapAbandoned?.(abandonedAfterSeconds);
  }

  async stop() {
    if (this.timer) clearInterval(this.timer);
    if (this.liveness) clearInterval(this.liveness);
    this.timer = undefined;
    this.liveness = undefined;
    for (const c of this.running.values()) c.abort();
  }

  /** Stop a running job whose cancellation was requested. */
  async cancel(id: string) {
    const ok = await this.store.requestCancel(id);
    this.running.get(id)?.abort();
    return ok;
  }

  /** Claim and start jobs up to the concurrency limit; returns the promises of jobs started now. */
  async tick(): Promise<Promise<void>[]> {
    const started: Promise<void>[] = [];
    while (this.running.size < this.concurrency) {
      const job = await this.store.claimNext(this.workerId, this.kinds());
      if (!job) break;
      const executor = this.executors.get(job.kind)!;
      const controller = new AbortController();
      this.running.set(job.id, controller);
      const timeout = setTimeout(() => controller.abort(new Error("timed out")), executor.timeoutMs);
      started.push(
        (async () => {
          // Progress lines are written one after another, in the order the engine reported them.
          let progress: Promise<void> = Promise.resolve();
          const report = (m: string) => {
            progress = progress.then(() => this.store.addProgress(job.id, m)).catch(() => {});
          };
          try {
            const output = await executor.run(job.input, { signal: controller.signal, progress: report });
            await progress;
            if (controller.signal.aborted) throw controller.signal.reason ?? new Error("cancelled");
            await this.store.finish(job.id, { state: "succeeded", result: { output, outputSha256: sha256Json(output), engine: executor.identity() } });
          } catch (e) {
            await progress;
            const current = await this.store.get(job.id);
            const reason = controller.signal.reason;
            if (current?.state === "cancelling") await this.store.finish(job.id, { state: "cancelled" });
            else await this.store.finish(job.id, { state: "failed", error: String(reason instanceof Error ? reason.message : e instanceof Error ? e.message : e) });
          } finally {
            clearTimeout(timeout);
            this.running.delete(job.id);
          }
        })(),
      );
    }
    return started;
  }
}
