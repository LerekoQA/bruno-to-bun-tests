import { logger as baseLogger } from "./logger";
import { verifySha512CryptAsync } from "./sha512CryptPool";

const logger = baseLogger.child({ label: "VERIFY-PASSWORD" });

/** The single place the write-side algorithm is chosen. */
export function hashPassword(password: string): Promise<string> {
  return Bun.password.hash(password, { algorithm: "bcrypt" });
}

/** $6$ is sha512_crypt, the scheme being migrated away from. */
export function isLegacyPasswordHash(hash: string): boolean {
  return hash.startsWith("$6$");
}

/** Throws Sha512PoolError if the legacy pool fails — transient, not a bad password. */
export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  if (isLegacyPasswordHash(hash)) {
    return verifySha512CryptAsync(password, hash);
  }

  if (hash.startsWith("$2b$") || hash.startsWith("$2a$") || hash.startsWith("$argon2")) {
    return Bun.password.verify(password, hash);
  }

  logger.warn(`unknown password hash prefix: ${hash.slice(0, hash.indexOf("$", 1) + 1) || hash.slice(0, 4)}...`);
  return false;
}
