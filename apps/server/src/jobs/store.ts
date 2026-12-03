/**
 * ECO-02.002 — job storage. The runner talks only to `JobStore`; the PostgreSQL implementation
 * (claim with `FOR UPDATE SKIP LOCKED`) arrives with the central database in ECO-02.003.
 */
import { randomUUID } from "node:crypto";
import { TERMINAL_STATES, type Job, type JobResult } from "./types";
import { sha256Json } from "./digest";

export interface JobStore {
  /** With an idempotency key, a repeat of the same submission returns the existing job; the same key with a
   *  different submission throws `IdempotencyConflict`. */
  create(kind: string, input: unknown, submittedBy: string, idempotencyKey?: string): Promise<Job>;
  get(id: string): Promise<Job | undefined>;
  /** Atomically moves the oldest queued job to running for this worker; undefined when none. */
  claimNext(workerId: string, kinds: string[]): Promise<Job | undefined>;
  addProgress(id: string, message: string): Promise<void>;
  /** queued → cancelled at once; running → cancelling (the runner stops it). False when already finished. */
  requestCancel(id: string): Promise<boolean>;
  /** Optional for stores shared by several processes: mark this worker's jobs as alive. */
  heartbeat?(workerId: string, ids: string[]): Promise<void>;
  /** Optional: end jobs whose worker stopped sending heartbeats; returns how many. */
  reapAbandoned?(olderThanSeconds: number): Promise<number>;
  finish(id: string, outcome: { state: "succeeded"; result: JobResult } | { state: "failed"; error: string } | { state: "cancelled" }): Promise<void>;
}

const MAX_PROGRESS = 200;
const MAX_PROGRESS_CHARS = 500;
const now = () => new Date().toISOString();

export class IdempotencyConflict extends Error {
  constructor() {
    super("This idempotency key was already used for a different submission.");
  }
}

/** Same key, same submission? Used by both stores. */
export function assertSameSubmission(existing: Job, kind: string, inputSha256: string, submittedBy: string) {
  if (existing.kind !== kind || existing.inputSha256 !== inputSha256 || existing.submittedBy !== submittedBy) throw new IdempotencyConflict();
}

export class MemoryJobStore implements JobStore {
  private jobs = new Map<string, Job>();
  private keys = new Map<string, string>();

  async create(kind: string, input: unknown, submittedBy: string, idempotencyKey?: string): Promise<Job> {
    const inputSha256 = sha256Json(input);
    const seen = idempotencyKey ? this.jobs.get(this.keys.get(idempotencyKey) ?? "") : undefined;
    if (seen) {
      assertSameSubmission(seen, kind, inputSha256, submittedBy);
      return structuredClone(seen);
    }
    const job: Job = { id: randomUUID(), kind, input, inputSha256, submittedBy, state: "queued", progress: [], createdAt: now() };
    this.jobs.set(job.id, job);
    if (idempotencyKey) this.keys.set(idempotencyKey, job.id);
    return structuredClone(job);
  }

  async get(id: string) {
    const job = this.jobs.get(id);
    return job && structuredClone(job);
  }

  async claimNext(workerId: string, kinds: string[]) {
    const next = [...this.jobs.values()].filter((j) => j.state === "queued" && kinds.includes(j.kind)).sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
    if (!next) return undefined;
    Object.assign(next, { state: "running", startedAt: now(), workerId });
    return structuredClone(next);
  }

  async addProgress(id: string, message: string) {
    const job = this.jobs.get(id);
    if (!job) return;
    job.progress.push({ at: now(), message: message.slice(0, MAX_PROGRESS_CHARS) });
    if (job.progress.length > MAX_PROGRESS) job.progress.splice(0, job.progress.length - MAX_PROGRESS);
  }

  async requestCancel(id: string) {
    const job = this.jobs.get(id);
    if (!job || TERMINAL_STATES.includes(job.state)) return false;
    if (job.state === "queued") Object.assign(job, { state: "cancelled", finishedAt: now() });
    else job.state = "cancelling";
    return true;
  }

  async finish(id: string, outcome: Parameters<JobStore["finish"]>[1]) {
    const job = this.jobs.get(id);
    if (!job || TERMINAL_STATES.includes(job.state)) return;
    Object.assign(job, { ...outcome, finishedAt: now() });
  }
}
