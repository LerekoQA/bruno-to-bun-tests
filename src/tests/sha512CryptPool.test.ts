import { afterAll, describe, expect, test } from "bun:test";

import { shutdownSha512Pool, verifySha512CryptAsync } from "../util/sha512CryptPool";

const HASH = "$6$saltstring$svn8UoSVapNtMuq1ukKS4tPQd8iKwSMHWjl/O817G3uBnIFNjnQJuesI68u4OTLiBFdcbYEdFCoEOfaS35inz1";
const PASSWORD = "Hello world!";

afterAll(async () => {
  await shutdownSha512Pool();
});

describe("sha512CryptPool", () => {
  test("keeps results matched to their request under concurrency", async () => {
    const inputs = Array.from({ length: 24 }, (_, i) => (i % 2 === 0 ? PASSWORD : `wrong-${i}`));
    const results = await Promise.all(inputs.map(password => verifySha512CryptAsync(password, HASH)));
    expect(results).toEqual(inputs.map(password => password === PASSWORD));
  });

  test("answers a malformed hash instead of killing the worker", async () => {
    expect(await verifySha512CryptAsync(PASSWORD, "$6$notahash")).toBe(false);
    expect(await verifySha512CryptAsync(PASSWORD, HASH)).toBe(true);
  });
});
