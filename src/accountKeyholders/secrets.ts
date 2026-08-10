import { decryptSecret, encryptSecret, isEncrypted } from "util/secretCrypto";
import { makeEncryptionKeyResolver } from "util/secrets/encryptionKey";

export const getAccountKeyholderEncryptionKey = makeEncryptionKeyResolver({
  label: "ACCOUNT_KEYHOLDER",
  envVar: "DA_ACCOUNT_KEYHOLDER_ENCRYPTION_KEY",
  secretNameEnvVar: "DA_ACCOUNT_KEYHOLDER_ENCRYPTION_KEY_SECRET_NAME",
  defaultSecretName: "account-keyholder-encryption-key",
});

export async function encryptAccountKeyholderSecret(plaintext: string): Promise<string> {
  return encryptSecret(plaintext, await getAccountKeyholderEncryptionKey());
}

export async function decryptAccountKeyholderSecret(value: string): Promise<string> {
  if (!isEncrypted(value)) {
    throw new Error("Account keyholder secret is not in the expected encrypted format");
  }

  return decryptSecret(value, await getAccountKeyholderEncryptionKey());
}
