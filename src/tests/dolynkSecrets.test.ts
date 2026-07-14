import { beforeAll, describe, expect, test } from "bun:test";

import { decryptDolynkSecret, encryptDolynkSecret } from "../dolynk/secrets";
import { generateKey } from "../util/secretCrypto";

describe("dolynkSecrets", () => {
  beforeAll(() => {
    // Force the env-var fallback path; the resolved key is cached per process.
    delete process.env.DA_SECRET_MANAGER_SOURCE;
    process.env.DA_DOLYNK_ENCRYPTION_KEY = generateKey();
  });

  test("v1 round trip uses the dolynk key", async () => {
    const ciphertext = await encryptDolynkSecret("hunter2");
    expect(ciphertext.startsWith("enc:v1:")).toBe(true);
    expect(await decryptDolynkSecret(ciphertext)).toBe("hunter2");
  });

  test("unprefixed values pass through unchanged", async () => {
    expect(await decryptDolynkSecret("hunter2")).toBe("hunter2");
  });
});
