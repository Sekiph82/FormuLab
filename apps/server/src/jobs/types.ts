/** ECO-02.002 — job model for the FormuLab Server. */
export const JOB_STATES = ["queued", "running", "cancelling", "succeeded", "failed", "cancelled"] as const;
export type JobState = (typeof JOB_STATES)[number];
export const TERMINAL_STATES: readonly JobState[] = ["succeeded", "failed", "cancelled"];

export interface JobProgress {
  at: string;
  message: string;
}

/** Identity of what produced a result, so it can be traced and re-run. */
export interface EngineIdentity {
  kind: string;
  /** For Python engines: repository-relative script path and the SHA-256 of its bytes. */
  script?: string;
  scriptSha256?: string;
  pythonLockSha256?: string;
  /** Version scope of the shared TypeScript engines the server was built with. */
  sharedScope: string;
}

export interface JobResult {
  output: unknown;
  outputSha256: string;
  engine: EngineIdentity;
}

export interface Job {
  id: string;
  kind: string;
  input: unknown;
  inputSha256: string;
  submittedBy: string;
  state: JobState;
  progress: JobProgress[];
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  workerId?: string;
  result?: JobResult;
  error?: string;
}
