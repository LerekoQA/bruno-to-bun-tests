import { eq } from "drizzle-orm";

import { db } from "../db";
import { sites } from "../db/schemas/sites";
import type { AuraConfig, SiteMetaWithAura } from "../models/aura/auraSchemas";
import type { ModelId } from "../models/common/modelId";
import { decryptSecret, isEncrypted } from "../util/secretCrypto";
import { makeEncryptionKeyResolver } from "../util/secrets/encryptionKey";
import { AuraClient } from "./client";

const AURA_BASE_URL = process.env.DA_AURA_PANIC_BASE_URL || "https://staging-panic.aura.services";

const getAuraEncryptionKey = makeEncryptionKeyResolver({
  label: "AURA",
  envVar: "DA_AURA_ENCRYPTION_KEY",
  secretNameEnvVar: "DA_AURA_ENCRYPTION_KEY_SECRET_NAME",
  defaultSecretName: "aura-encryption-key",
});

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
