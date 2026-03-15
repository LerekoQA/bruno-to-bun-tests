import { logger as baseLogger } from "./logger";
import { verifySha512Crypt } from "./sha512Crypt";

const logger = baseLogger.child({ label: "VERIFY-PASSWORD" });

/**
 * Unified password verification that detects the hash algorithm from the
 * stored hash prefix and delegates to the appropriate verifier.
 *
 * Supports: sha512_crypt ($6$), bcrypt ($2b$/$2a$), argon2 ($argon2)
 */
export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  if (hash.startsWith("$6$")) {
    return verifySha512Crypt(password, hash);
  }

  // Defer to Bun.password.verify for bcrypt and argon2
  if (hash.startsWith("$2b$") || hash.startsWith("$2a$") || hash.startsWith("$argon2")) {
    return Bun.password.verify(password, hash);
  }

  logger.warn(`unknown password hash prefix: ${hash.slice(0, hash.indexOf("$", 1) + 1) || hash.slice(0, 4)}...`);
  return false;
}
