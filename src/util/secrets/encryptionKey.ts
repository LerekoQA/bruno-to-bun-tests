import { logger as baseLogger } from "../logger";
import { getSecret } from "../secretManager";

type EncryptionKeyOptions = {
  label: string;
  envVar: string;
  secretNameEnvVar: string;
  defaultSecretName: string;
};

// Builds a getter for a feature's encryption key, resolved once per process
// and cached. Secret Manager is the primary source (production); the env var
// is the fallback (local dev). Failures don't poison the cache — the next
// caller retries.
export function makeEncryptionKeyResolver({ label, envVar, secretNameEnvVar, defaultSecretName }: EncryptionKeyOptions) {
  const logger = baseLogger.child({ label });
  let cached: Promise<string> | null = null;

  async function resolve(): Promise<string> {
    const source = process.env.DA_SECRET_MANAGER_SOURCE;
    if (source) {
      const secretName = process.env[secretNameEnvVar] || defaultSecretName;
      logger.debug(`resolving ${label.toLowerCase()} encryption key from secret manager (${source}, ${secretName})`);
      return getSecret(secretName, source);
    }
    const envKey = process.env[envVar];
    if (envKey) {
      return envKey;
    }
    throw new Error(
      `${label}: no encryption key available — set DA_SECRET_MANAGER_SOURCE (preferred, key name defaults to '${defaultSecretName}') or ${envVar}`,
    );
  }

  return function getEncryptionKey(): Promise<string> {
    if (!cached) {
      const promise = resolve();
      promise.catch(() => {
        if (cached === promise) {
          cached = null;
        }
      });
      cached = promise;
    }
    return cached;
  };
}
