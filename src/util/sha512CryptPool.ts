import { Worker } from "node:worker_threads";

import { positiveEnv } from "./config";
import { ApiError } from "./errors";
import { logger as baseLogger } from "./logger";

const logger = baseLogger.child({ label: "SHA512-POOL" });

const POOL_SIZE = positiveEnv("DA_SHA512_POOL_SIZE", 2);
const MAX_IN_FLIGHT = 64;
const TASK_TIMEOUT_MS = 10_000;

/** 503: transient, not a rejected password. */
export class Sha512PoolError extends ApiError {
  constructor(message: string) {
    super(message, 503);
    this.name = "Sha512PoolError";
  }
}

interface PendingTask {
  resolve: (ok: boolean) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
  owner: PoolWorker;
}

let pool: PoolWorker[] | null = null;
let nextTaskId = 0;
const pending = new Map<number, PendingTask>();

function take(id: number): PendingTask | undefined {
  const task = pending.get(id);
  if (!task) {
    return undefined;
  }
  clearTimeout(task.timer);
  pending.delete(id);
  task.owner.inFlight--;
  return task;
}

function failTasksFor(owner: PoolWorker, error: Error) {
  for (const [id, task] of pending) {
    if (task.owner === owner) {
      take(id)?.reject(error);
    }
  }
}

class PoolWorker {
  inFlight = 0;
  worker: Worker;

  constructor() {
    this.worker = this.start();
  }

  private start(): Worker {
    const worker = new Worker(new URL("./sha512CryptWorker.ts", import.meta.url));
    worker.on("message", ({ id, ok }: { id: number; ok: boolean }) => take(id)?.resolve(ok));
    worker.on("error", error => this.replace(worker, error instanceof Error ? error : new Error(String(error))));
    worker.on("exit", code => {
      if (code !== 0) {
        this.replace(worker, new Sha512PoolError(`sha512_crypt worker exited with code ${code}`));
      }
    });

    worker.unref();
    return worker;
  }

  // `error` and `exit` both fire for one death, and neither may respawn into a shut-down pool.
  private replace(dead: Worker, error: Error) {
    if (this.worker !== dead || !pool?.includes(this)) {
      return;
    }
    logger.error(error.message);
    failTasksFor(this, error);
    this.worker = this.start();
  }

  // A verify is uninterruptible sync work, so a timed-out worker keeps burning a core on a result
  // nobody wants and would still look idle to the scheduler. Killing it is the only way to reclaim it.
  recycle(stuck: Worker, error: Error) {
    if (this.worker !== stuck) {
      return;
    }
    this.replace(stuck, error);
    void stuck.terminate();
  }
}

function ensurePool(): PoolWorker[] {
  if (!pool) {
    pool = Array.from({ length: POOL_SIZE }, () => new PoolWorker());
    logger.info(`started ${POOL_SIZE} sha512_crypt verification worker(s)`);
  }
  return pool;
}

/** Off-thread because sha512_crypt is CPU-bound and its cost scales with the hash's round count. */
export function verifySha512CryptAsync(password: string, hash: string): Promise<boolean> {
  if (pending.size >= MAX_IN_FLIGHT) {
    logger.warn(`rejecting sha512_crypt verification: ${pending.size} already in flight`);
    return Promise.reject(new Sha512PoolError(`sha512_crypt verification pool is saturated (${pending.size} in flight)`));
  }

  // Least-loaded, not round-robin: a slow high-round hash would otherwise park later requests behind it.
  const owner = ensurePool().reduce((best, candidate) => (candidate.inFlight < best.inFlight ? candidate : best));
  const id = nextTaskId++;

  const stuck = owner.worker;

  return new Promise<boolean>((resolve, reject) => {
    const timer = setTimeout(() => {
      take(id)?.reject(new Sha512PoolError(`sha512_crypt verification timed out after ${TASK_TIMEOUT_MS}ms`));
      // Everything else queued on this worker is at least as stale, so fail it now rather than at its own timeout.
      owner.recycle(stuck, new Sha512PoolError("sha512_crypt worker recycled after a verification timeout"));
    }, TASK_TIMEOUT_MS);
    timer.unref();

    owner.inFlight++;
    pending.set(id, { resolve, reject, timer, owner });
    owner.worker.postMessage({ id, password, hash });
  });
}

export async function shutdownSha512Pool(): Promise<void> {
  if (!pool) {
    return;
  }
  const workers = pool;
  pool = null;
  for (const id of pending.keys()) {
    take(id)?.reject(new Sha512PoolError("sha512_crypt pool is shutting down"));
  }
  await Promise.all(workers.map(({ worker }) => worker.terminate()));
}
