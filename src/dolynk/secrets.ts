import { logger as baseLogger } from "../util/logger";
import { decryptSecret, encryptSecret, isEncrypted } from "../util/secretCrypto";
import { getSecret } from "../util/secretManager";

const logger = baseLogger.child({ label: "DOLYNK" });

const DEFAULT_DOLYNK_KEY_SECRET_NAME = "dolynk-encryption-key";

// Resolved once per process and cached. Secret Manager is the primary source
// (production); DA_DOLYNK_ENCRYPTION_KEY is the fallback (local dev). Failures
// don't poison the cache — the next caller retries.
let dolynkEncryptionKey: Promise<string> | null = null;

async function resolveDolynkEncryptionKey(): Promise<string> {
  const source = process.env.DA_SECRET_MANAGER_SOURCE;
  if (source) {
    const secretName = process.env.DA_DOLYNK_ENCRYPTION_KEY_SECRET_NAME || DEFAULT_DOLYNK_KEY_SECRET_NAME;
    logger.debug(`resolving dolynk encryption key from secret manager (${source}, ${secretName})`);
    return getSecret(secretName, source);
  }
  const envKey = process.env.DA_DOLYNK_ENCRYPTION_KEY;
  if (envKey) {
    return envKey;
  }
  throw new Error(
    "DOLYNK: no encryption key available — set DA_SECRET_MANAGER_SOURCE (preferred, key name defaults to 'dolynk-encryption-key') or DA_DOLYNK_ENCRYPTION_KEY",
  );
}

export function getDolynkEncryptionKey(): Promise<string> {
  if (!dolynkEncryptionKey) {
    const promise = resolveDolynkEncryptionKey();
    promise.catch(() => {
      if (dolynkEncryptionKey === promise) {
        dolynkEncryptionKey = null;
      }
    });
    dolynkEncryptionKey = promise;
  }
  return dolynkEncryptionKey;
}

export async function encryptDolynkSecret(plaintext: string): Promise<string> {
  return encryptSecret(plaintext, await getDolynkEncryptionKey());
}

// Dual-read: `enc:v1:`-prefixed values use the dolynk key; anything else is
// treated as stored plaintext from before the encryption rollout. Drop the
// plaintext branch once all rows have been re-encrypted.
export async function decryptDolynkSecret(value: string): Promise<string> {
  if (isEncrypted(value)) {
    return decryptSecret(value, await getDolynkEncryptionKey());
  }
  return value;
}
