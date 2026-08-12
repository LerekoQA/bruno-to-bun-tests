import { parentPort } from "node:worker_threads";

import { verifySha512Crypt } from "./sha512Crypt";

interface VerifyRequest {
  id: number;
  password: string;
  hash: string;
}

const port = parentPort;
if (!port) {
  throw new Error("sha512CryptWorker must be started as a worker thread");
}

// An uncaught throw kills the worker and fails every task queued on it.
port.on("message", ({ id, password, hash }: VerifyRequest) => {
  let ok: boolean;
  try {
    ok = verifySha512Crypt(password, hash);
  } catch {
    ok = false;
  }
  port.postMessage({ id, ok });
});
