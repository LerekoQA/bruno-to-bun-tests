import { eq } from "drizzle-orm";

import { db } from "../db";
import { sites } from "../db/schemas/sites";
import type { AuraConfig, SiteMetaWithAura } from "../models/aura/auraSchemas";
import type { ModelId } from "../models/common/modelId";
import { logger as baseLogger } from "../util/logger";
import { decryptSecret, isEncrypted } from "../util/secretCrypto";
import { getSecret } from "../util/secretManager";
import { AuraClient } from "./client";

const logger = baseLogger.child({ label: "AURA" });

const AURA_BASE_URL = process.env.DA_AURA_PANIC_BASE_URL || "https://staging-panic.aura.services";
const DEFAULT_AURA_KEY_SECRET_NAME = "aura-encryption-key";

// Resolved once per process and cached. Secret Manager is the primary source
// (production); DA_AURA_ENCRYPTION_KEY is the fallback (local dev). Failures
// don't poison the cache — the next caller retries.
let auraEncryptionKey: Promise<string> | null = null;

async function resolveAuraEncryptionKey(): Promise<string> {
  const source = process.env.DA_SECRET_MANAGER_SOURCE;
  if (source) {
    const secretName = process.env.DA_AURA_ENCRYPTION_KEY_SECRET_NAME || DEFAULT_AURA_KEY_SECRET_NAME;
    logger.debug(`resolving aura encryption key from secret manager (${source}, ${secretName})`);
    return getSecret(secretName, source);
  }
  const envKey = process.env.DA_AURA_ENCRYPTION_KEY;
  if (envKey) {
    return envKey;
  }
  throw new Error(
    "AURA: no encryption key available — set DA_SECRET_MANAGER_SOURCE (preferred, key name defaults to 'aura-encryption-key') or DA_AURA_ENCRYPTION_KEY",
  );
}

function getAuraEncryptionKey(): Promise<string> {
  if (!auraEncryptionKey) {
    const promise = resolveAuraEncryptionKey();
    promise.catch(() => {
      if (auraEncryptionKey === promise) {
        auraEncryptionKey = null;
      }
    });
    auraEncryptionKey = promise;
  }
  return auraEncryptionKey;
}

export async function getAuraConfig(siteId: ModelId): Promise<AuraConfig> {
  const [site] = await db.select({ enabled: sites.enabled, meta: sites.meta }).from(sites).where(eq(sites.id, siteId)).limit(1);

  if (!site) {
    throw new Error(`AURA: site_id ${siteId} not found`);
  }
  if (!site.enabled) {
    throw new Error(`AURA: site_id ${siteId} disabled`);
  }

  const aura = (site.meta as SiteMetaWithAura | null)?.aura;
  if (!aura?.client_id || !aura.client_secret || !aura.external_ref) {
    throw new Error(`AURA: site_id ${siteId} missing or invalid credentials`);
  }

  // Only resolve the encryption key when we actually need it. Legacy plaintext
  // rows are returned as-is so envs that haven't been migrated (or haven't had
  // the key provisioned yet) keep working.
  let clientSecret = aura.client_secret;
  if (isEncrypted(clientSecret)) {
    clientSecret = await decryptSecret(clientSecret, await getAuraEncryptionKey());
  }

  return { clientId: aura.client_id, clientSecret, externalRef: aura.external_ref };
}

/**
 * Build an Aura client bound to a single site's credentials. Callers making
 * multiple Aura calls for the same site should hold on to the returned
 * instance — re-invoking this factory re-hits the DB for the site's config.
 */
export async function getAuraClient(siteId: ModelId): Promise<AuraClient> {
  if (!AURA_BASE_URL) {
    throw new Error("AURA: DA_AURA_PANIC_BASE_URL is not configured");
  }
  const config = await getAuraConfig(siteId);
  return new AuraClient({ siteId, ...config, baseUrl: AURA_BASE_URL });
}
