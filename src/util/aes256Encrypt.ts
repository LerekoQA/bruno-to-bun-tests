const IV_LENGTH = 12;

async function getKey(): Promise<CryptoKey> {
  const keyHex = process.env.DA_ENCRYPTION_KEY;
  if (!keyHex) {
    throw new Error("DA_ENCRYPTION_KEY is not set");
  }
  const keyBytes = Buffer.from(keyHex, "hex");
  if (keyBytes.length !== 32) {
    throw new Error("DA_ENCRYPTION_KEY must be 32 bytes (64 hex chars)");
  }
  return crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}

// Returns a hex string: iv (12B) + ciphertext+tag
export async function aesEncrypt(plaintext: string): Promise<string> {
  const key = await getKey();
  const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(plaintext));
  const result = new Uint8Array(IV_LENGTH + encrypted.byteLength);
  result.set(iv);
  result.set(new Uint8Array(encrypted), IV_LENGTH);
  return Buffer.from(result).toString("hex");
}

// Accepts the hex string produced by aesEncrypt()
export async function aesDecrypt(ciphertext: string): Promise<string> {
  const key = await getKey();
  const buf = Buffer.from(ciphertext, "hex");
  const iv = buf.subarray(0, IV_LENGTH);
  const data = buf.subarray(IV_LENGTH);
  const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, data);
  return new TextDecoder().decode(decrypted);
}
