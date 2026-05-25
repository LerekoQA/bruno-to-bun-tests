import { logger } from "../util/logger";
import { sanitizeUrl } from "../util/password";

type Executable = { execute: (query: string) => Promise<unknown> };

const STALE_TIMEOUT_MS = 5000;

export function createConnectionCheck(client: Executable, label: string, connectionString: string) {
  let ready = false;
  let lastCheck = Date.now();

  async function testConnection() {
    try {
      const start = performance.now();
      await client.execute("SELECT 1");
      const duration = performance.now() - start;
      logger.debug(`${label} connection established`, { duration, url: sanitizeUrl(connectionString) });
      ready = true;
    } catch (_error) {
      logger.warn(`${label} connection failed`, { url: sanitizeUrl(connectionString) });
      ready = false;
    }
    lastCheck = Date.now();
  }

  async function check() {
    if (lastCheck + STALE_TIMEOUT_MS < Date.now()) {
      await testConnection();
    }
    return ready;
  }

  testConnection().catch(err => logger.error(err));
  return check;
}
