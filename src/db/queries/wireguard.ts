import { db } from "db";
import { wireguard } from "db/schemas/wireguard";
import { eq } from "drizzle-orm";
import type { ModelId } from "models/common/modelId";

export async function isWireguardSite(siteId: ModelId): Promise<boolean> {
  const [row] = await db.select({ id: wireguard.id }).from(wireguard).where(eq(wireguard.siteId, siteId));
  return !!row;
}
