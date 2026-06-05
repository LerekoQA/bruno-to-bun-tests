import { describe, expect, test } from "bun:test";

import { decryptHex, decryptSecret, encryptHex, encryptSecret, generateKey, isEncrypted, PREFIX } from "../util/secretCrypto";

describe("secretCrypto", () => {
  test("round trip", async () => {
    const key = generateKey();
    const ciphertext = await encryptSecret("hunter2", key);
    expect(ciphertext.startsWith(PREFIX)).toBe(true);
    expect(await decryptSecret(ciphertext, key)).toBe("hunter2");
  });

  test("nonce is random", async () => {
    const key = generateKey();
    const a = await encryptSecret("same-plaintext", key);
    const b = await encryptSecret("same-plaintext", key);
    expect(a).not.toBe(b);
    expect(await decryptSecret(a, key)).toBe("same-plaintext");
    expect(await decryptSecret(b, key)).toBe("same-plaintext");
  });

  test("decrypt passes through unprefixed plaintext (dual-read path)", async () => {
    const key = generateKey();
    expect(await decryptSecret("legacy-plaintext", key)).toBe("legacy-plaintext");
  });

  test("isEncrypted prefix check", async () => {
    const key = generateKey();
    expect(isEncrypted(await encryptSecret("x", key))).toBe(true);
    expect(isEncrypted("legacy-plaintext")).toBe(false);
    expect(isEncrypted(null)).toBe(false);
    expect(isEncrypted(undefined)).toBe(false);
    expect(isEncrypted("")).toBe(false);
  });

  test("tampered ciphertext rejected", async () => {
    const key = generateKey();
    const ciphertext = await encryptSecret("hunter2", key);
    const body = ciphertext.slice(PREFIX.length);
    const flipped = (body[0] !== "B" ? "B" : "C") + body.slice(1);
    const tampered = PREFIX + flipped;
    await expect(decryptSecret(tampered, key)).rejects.toThrow();
  });

  test("wrong key rejected", async () => {
    const keyA = generateKey();
    const keyB = generateKey();
    const ciphertext = await encryptSecret("hunter2", keyA);
    await expect(decryptSecret(ciphertext, keyB)).rejects.toThrow();
  });

  test("invalid key length rejected", async () => {
    const shortKey = Buffer.alloc(16).toString("base64");
    await expect(encryptSecret("hunter2", shortKey)).rejects.toThrow(/32 bytes/);
  });

  test("generated keys round-trip", async () => {
    const k = generateKey();
    expect(await decryptSecret(await encryptSecret("v", k), k)).toBe("v");
  });

  test("hex variant: round trip", async () => {
    const keyHex = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("hex");
    const ciphertext = await encryptHex("hunter2", keyHex);
    expect(ciphertext).toMatch(/^[0-9a-f]+$/);
    expect(ciphertext.startsWith(PREFIX)).toBe(false);
    expect(await decryptHex(ciphertext, keyHex)).toBe("hunter2");
  });

  test("hex variant: nonce is random", async () => {
    const keyHex = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("hex");
    const a = await encryptHex("same-plaintext", keyHex);
    const b = await encryptHex("same-plaintext", keyHex);
    expect(a).not.toBe(b);
    expect(await decryptHex(a, keyHex)).toBe("same-plaintext");
    expect(await decryptHex(b, keyHex)).toBe("same-plaintext");
  });

  test("hex variant: wrong key rejected", async () => {
    const keyA = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("hex");
    const keyB = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("hex");
    const ciphertext = await encryptHex("hunter2", keyA);
    await expect(decryptHex(ciphertext, keyB)).rejects.toThrow();
  });

  test("hex variant: tampered ciphertext rejected", async () => {
    const keyHex = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("hex");
    const ciphertext = await encryptHex("hunter2", keyHex);
    // Flip a byte in the ciphertext region (after the 24-char hex nonce).
    const flipped = (ciphertext[30] !== "a" ? "a" : "b") + ciphertext.slice(31);
    const tampered = ciphertext.slice(0, 30) + flipped;
    await expect(decryptHex(tampered, keyHex)).rejects.toThrow();
  });

  test("hex variant: invalid key length rejected", async () => {
    const shortKey = Buffer.alloc(16).toString("hex");
    await expect(encryptHex("hunter2", shortKey)).rejects.toThrow(/32 bytes/);
  });

  test("hex variant: fixed wire-format vector (NoIP back-compat anchor)", async () => {
    // Fixed AES-GCM test vector for the legacy hex format used by NoIP.
    // AES-GCM is deterministic for a given (key, nonce, plaintext) — any
    // conformant implementation produces the same bytes. This anchors the
    // on-the-wire format that the downstream NoIP DDNS reader (separate
    // service) expects, so an accidental format change fails this test
    // before it breaks prod.
    //
    // Reproduce with OpenSSL:
    //   echo -n "hunter2" | openssl enc -aes-256-gcm \
    //     -K "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f" \
    //     -iv "000102030405060708090a0b" -nosalt
    //   # Concatenate iv || ciphertext || tag and hex-encode.
    //
    // Uses the same 32-byte key as the v1 vector above, just hex-encoded —
    // so both wrappers validate the same crypto core through their format.
    const keyHex = "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f";
    const ciphertextHex = "000102030405060708090a0b2f77b86fa097f0d90d1d0fc1b1caf626af6f2b910e8199";
    expect(await decryptHex(ciphertextHex, keyHex)).toBe("hunter2");
  });

  test("decrypts python-produced ciphertext (cross-impl vector)", async () => {
    // Fixed AES-GCM test vector. AES-GCM is deterministic for a given
    // (key, nonce, plaintext) — any conformant implementation produces the
    // same bytes — so this ciphertext doubles as a Python↔TS interop check.
    //
    // Reproduce on the Python side with:
    //   from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    //   import base64
    //   key = base64.b64decode("AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=")
    //   nonce = bytes.fromhex("000102030405060708090a0b")
    //   ct = AESGCM(key).encrypt(nonce, b"hunter2", None)
    //   assert "enc:v1:" + base64.b64encode(nonce + ct).decode() == \
    //     "enc:v1:AAECAwQFBgcICQoLL3e4b6CX8NkNHQ/Bscr2Jq9vK5EOgZk="
    //
    // If deepalertutils3.crypto.encrypt_secret ever changes its on-the-wire
    // format, this test will fail and we'll know before prod does.
    const key = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=";
    const ciphertext = "enc:v1:AAECAwQFBgcICQoLL3e4b6CX8NkNHQ/Bscr2Jq9vK5EOgZk=";
    expect(await decryptSecret(ciphertext, key)).toBe("hunter2");
  });
});
