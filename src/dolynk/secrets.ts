import { decryptSecret, encryptSecret, isEncrypted } from "../util/secretCrypto";
import { makeEncryptionKeyResolver } from "../util/secrets/encryptionKey";

export const getDolynkEncryptionKey = makeEncryptionKeyResolver({
  label: "DOLYNK",
  envVar: "DA_DOLYNK_ENCRYPTION_KEY",
  secretNameEnvVar: "DA_DOLYNK_ENCRYPTION_KEY_SECRET_NAME",
  defaultSecretName: "dolynk-encryption-key",
});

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
