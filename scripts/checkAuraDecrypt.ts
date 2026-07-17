// Read-only sanity check for the Aura credential decryption path.
//
//   bun run scripts/checkAuraDecrypt.ts            # list candidate sites
//   bun run scripts/checkAuraDecrypt.ts <siteId>   # decrypt one site's creds
//   bun run scripts/checkAuraDecrypt.ts --all      # decrypt every aura site
//
// Never writes — only reads `site.meta.aura` and runs it through getAuraConfig.

import { sql } from "drizzle-orm";

import { getAuraConfig } from "../src/aura";
import { db } from "../src/db";
import { isEncrypted } from "../src/util/secretCrypto";

type CandidateRow = {
  id: number;
  name: string;
  enabled: boolean;
  encrypted: boolean;
  hasClientId: boolean;
  hasExternalRef: boolean;
} & Record<string, unknown>;

function preview(value: string, head = 4, tail = 2): string {
  if (value.length <= head + tail) {
    return "*".repeat(value.length);
  }
  return `${value.slice(0, head)}…${value.slice(-tail)} (len=${value.length})`;
}

const DEFAULT_AURA_KEY_SECRET_NAME = "aura-encryption-key";

function reportKeySource(): void {
  const source = process.env.DA_SECRET_MANAGER_SOURCE;
  const envKey = process.env.DA_AURA_ENCRYPTION_KEY;

  if (source) {
    const secretName = process.env.DA_AURA_ENCRYPTION_KEY_SECRET_NAME || DEFAULT_AURA_KEY_SECRET_NAME;
    console.log(`key source: secret manager (${source}, ${secretName})`);
  } else if (envKey) {
    const decoded = Buffer.from(envKey, "base64");
    console.log(`key source: DA_AURA_ENCRYPTION_KEY env var (b64 len=${envKey.length}, decoded bytes=${decoded.length})`);
    if (decoded.length !== 32) {
      console.warn("  WARN: decoded key is not 32 bytes — AES-256-GCM requires exactly 32");
    }
  } else {
    console.error("key source: NONE — set DA_SECRET_MANAGER_SOURCE (e.g. 'gcp:<project>') or DA_AURA_ENCRYPTION_KEY");
    process.exit(2);
  }
}

async function listCandidates(): Promise<CandidateRow[]> {
  const rows = await db.execute<CandidateRow>(sql`
    SELECT
      id,
      name,
      enabled,
      (meta#>>'{aura,client_secret}') LIKE 'enc:v1:%' AS encrypted,
      (meta#>>'{aura,client_id}') IS NOT NULL AS "hasClientId",
      (meta#>>'{aura,external_ref}') IS NOT NULL AS "hasExternalRef"
    FROM site
    WHERE (meta#>>'{aura,client_secret}') IS NOT NULL
    ORDER BY encrypted DESC, id ASC
  `);
  return rows as unknown as CandidateRow[];
}

async function showCandidates(): Promise<void> {
  const rows = await listCandidates();
  if (!rows.length) {
    console.log("no sites have meta.aura.client_secret set");
    return;
  }
  console.log(`found ${rows.length} site(s) with aura.client_secret:`);
  console.table(rows);
  console.log("\nrun:  bun run scripts/checkAuraDecrypt.ts <siteId>");
  console.log("  or: bun run scripts/checkAuraDecrypt.ts --all");
}

async function checkOne(siteId: number): Promise<boolean> {
  const [row] = await db.execute<{ client_secret: string | null }>(sql`
    SELECT meta#>>'{aura,client_secret}' AS client_secret
    FROM site
    WHERE id = ${siteId}
    LIMIT 1
  `);
  const stored = (row as unknown as { client_secret: string | null } | undefined)?.client_secret ?? null;

  console.log(`\nsite ${siteId}`);
  if (stored == null) {
    console.log("  no stored client_secret — nothing to decrypt");
    return false;
  }
  console.log(`  stored format: ${isEncrypted(stored) ? "encrypted (enc:v1:)" : "legacy plaintext (dual-read pass-through)"}`);

  try {
    const cfg = await getAuraConfig(siteId);
    console.log("  decrypt: OK");
    console.log(`    clientId:     ${preview(cfg.clientId)}`);
    console.log(`    externalRef:  ${preview(cfg.externalRef)}`);
    console.log(`    clientSecret: ${preview(cfg.clientSecret)}`);
    return true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`  decrypt: FAIL — ${msg}`);
    return false;
  }
}

async function main(): Promise<void> {
  reportKeySource();
  const arg = process.argv[2];

  if (!arg) {
    await showCandidates();
    return;
  }

  if (arg === "--all") {
    const rows = await listCandidates();
    if (!rows.length) {
      console.log("no sites with aura.client_secret");
      return;
    }
    let pass = 0;
    let fail = 0;
    for (const row of rows) {
      const ok = await checkOne(row.id);
      ok ? pass++ : fail++;
    }
    console.log(`\nsummary: ${pass} ok, ${fail} failed (of ${rows.length})`);
    if (fail) {
      process.exit(1);
    }
    return;
  }

  const siteId = Number.parseInt(arg, 10);
  if (!Number.isFinite(siteId)) {
    console.error(`invalid siteId: ${arg}`);
    process.exit(2);
  }
  const ok = await checkOne(siteId);
  if (!ok) {
    process.exit(1);
  }
}

try {
  await main();
} finally {
  process.exit(process.exitCode ?? 0);
}
