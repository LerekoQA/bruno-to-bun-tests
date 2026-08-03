import { describe, expect, test } from "bun:test";
import { generateKeyPairSync } from "node:crypto";

import { rsaEncryptDolynkPassword } from "../dolynk/utils";

// No round trip — Node blocks RSA_PKCS1_PADDING for privateDecrypt, so this
// asserts the key assembly and padding are accepted and the output is a 2048-bit block.
describe("rsaEncryptDolynkPassword", () => {
  test("accepts a bare base64 public key body and emits base64 PKCS1 ciphertext", () => {
    const { publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    // Dolynk hands back the bare base64 body, newlines included.
    const body = publicKey.export({ type: "spki", format: "pem" }).toString().split("\n").slice(1, -2).join("\n");

    const ciphertext = rsaEncryptDolynkPassword(body, "hunter2");

    expect(Buffer.from(ciphertext, "base64").length).toBe(256);
    expect(ciphertext).not.toBe(rsaEncryptDolynkPassword(body, "hunter2"));
  });
});
