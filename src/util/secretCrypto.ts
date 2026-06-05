// AES-256-GCM helpers for encrypting individual secrets at rest.
//
// Two on-the-wire formats are supported over a single crypto core:
//
//   V1 (preferred, used by Aura):
//     `enc:v1:<base64(nonce(12) || ciphertext || tag(16))>`
//     The `enc:v1:` prefix lets readers distinguish encrypted values from
//     legacy plaintext during a transitional rollout and reserves a version
//     slot for a future algorithm or key-id change. Mirrors
//     deepalertutils3/crypto.py so the Python (writer) and TS (reader) sides
//     interop byte-for-byte.
//
//   Legacy hex (used by NoIP):
//     `<hex(iv(12) || ciphertext || tag(16))>`
//     No prefix, no versioning. Retained so the downstream NoIP DDNS reader
//     (in a separate service) keeps working unchanged.
//
// Adding a future format means a new pair of wrappers — the AES-GCM core
// (`gcmEncrypt`/`gcmDecrypt`) stays single-sourced.

export const PREFIX = "enc:v1:";
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;

const keyCache = new Map<string, Promise<CryptoKey>>();

function importKey(rawKey: Uint8Array<ArrayBuffer>, cacheKey: string): Promise<CryptoKey> {
  const cached = keyCache.get(cacheKey);
  if (cached) {
    return cached;
  }
  const promise = crypto.subtle.importKey("raw", rawKey, "AES-GCM", false, ["encrypt", "decrypt"]);
  // Don't cache rejected key-import attempts — let the next caller retry.
  promise.catch(() => keyCache.delete(cacheKey));
  keyCache.set(cacheKey, promise);
  return promise;
}

function keyFromB64(keyB64: string): Promise<CryptoKey> {
  const raw = Buffer.from(keyB64, "base64");
  if (raw.length !== KEY_BYTES) {
    return Promise.reject(new Error(`Encryption key must decode to ${KEY_BYTES} bytes, got ${raw.length}`));
  }
  return importKey(raw, `b64:${keyB64}`);
}

function keyFromHex(keyHex: string): Promise<CryptoKey> {
  const raw = Buffer.from(keyHex, "hex");
  if (raw.length !== KEY_BYTES) {
    return Promise.reject(new Error(`Encryption key must decode to ${KEY_BYTES} bytes (${KEY_BYTES * 2} hex chars), got ${raw.length}`));
  }
  return importKey(raw, `hex:${keyHex}`);
}

// AES-GCM core. Output layout: nonce || ciphertext || tag (one buffer).
async function gcmEncrypt(plaintext: string, key: CryptoKey): Promise<Uint8Array<ArrayBuffer>> {
  const nonce = crypto.getRandomValues(new Uint8Array(NONCE_BYTES));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, new TextEncoder().encode(plaintext)));
  const payload = new Uint8Array(NONCE_BYTES + ct.byteLength);
  payload.set(nonce);
  payload.set(ct, NONCE_BYTES);
  return payload;
}

async function gcmDecrypt(payload: Uint8Array<ArrayBuffer>, key: CryptoKey): Promise<string> {
  if (payload.length < NONCE_BYTES + TAG_BYTES) {
    throw new Error("Ciphertext payload is too short to be valid AES-GCM output");
  }
  const nonce = payload.subarray(0, NONCE_BYTES);
  const ct = payload.subarray(NONCE_BYTES);
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, key, ct);
  return new TextDecoder().decode(pt);
}

export function isEncrypted(value: string | null | undefined): value is string {
  return typeof value === "string" && value.startsWith(PREFIX);
}

export async function encryptSecret(plaintext: string, keyB64: string): Promise<string> {
  const payload = await gcmEncrypt(plaintext, await keyFromB64(keyB64));
  return PREFIX + Buffer.from(payload).toString("base64");
}

// Decrypts values carrying the `enc:v1:` prefix. Values without the prefix are
// returned unchanged — this is the dual-read path that keeps legacy plaintext
// rows working until the migration script has run in a given environment.
export async function decryptSecret(value: string, keyB64: string): Promise<string> {
  if (!isEncrypted(value)) {
    return value;
  }
  const payload = Buffer.from(value.slice(PREFIX.length), "base64");
  return gcmDecrypt(payload, await keyFromB64(keyB64));
}

// Legacy hex format used by NoIP. No prefix, no dual-read (the input is always
// expected to be a hex AES-GCM payload; malformed input throws). Kept on the
// wire so the downstream DDNS reader in another service doesn't have to change.
export async function encryptHex(plaintext: string, keyHex: string): Promise<string> {
  const payload = await gcmEncrypt(plaintext, await keyFromHex(keyHex));
  return Buffer.from(payload).toString("hex");
}

export async function decryptHex(ciphertextHex: string, keyHex: string): Promise<string> {
  const payload = Buffer.from(ciphertextHex, "hex");
  return gcmDecrypt(payload, await keyFromHex(keyHex));
}

export function generateKey(): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(KEY_BYTES))).toString("base64");
}
