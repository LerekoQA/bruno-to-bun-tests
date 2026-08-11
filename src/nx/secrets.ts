import { encryptSecret } from "util/secretCrypto";
import { makeEncryptionKeyResolver } from "util/secrets/encryptionKey";

export const getNxEncryptionKey = makeEncryptionKeyResolver({
  label: "NX",
  envVar: "DA_NX_ENCRYPTION_KEY",
  secretNameEnvVar: "DA_NX_ENCRYPTION_KEY_SECRET_NAME",
  defaultSecretName: "nx-encryption-key",
});

export async function encryptNxSecret(plaintext: string): Promise<string> {
  return encryptSecret(plaintext, await getNxEncryptionKey());
}
