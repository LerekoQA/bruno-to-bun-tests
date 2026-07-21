import { decryptSecret, encryptSecret } from "../util/secretCrypto";
import { makeEncryptionKeyResolver } from "../util/secrets/encryptionKey";

export const getTelegramEncryptionKey = makeEncryptionKeyResolver({
  label: "TELEGRAM",
  envVar: "DA_TELEGRAM_ENCRYPTION_KEY",
  secretNameEnvVar: "DA_TELEGRAM_ENCRYPTION_KEY_SECRET_NAME",
  defaultSecretName: "telegram-encryption-key",
});

export async function encryptTelegramSecret(plaintext: string): Promise<string> {
  return encryptSecret(plaintext, await getTelegramEncryptionKey());
}

// No dual-read plaintext fallback (unlike dolynk): telegram bot rows have
// always been written encrypted.
export async function decryptTelegramSecret(value: string): Promise<string> {
  return decryptSecret(value, await getTelegramEncryptionKey());
}
