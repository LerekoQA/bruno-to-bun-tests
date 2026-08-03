import { eq, isNull } from "drizzle-orm";

import { db } from "../db";
import { dolynkOrgLogin } from "../db/schemas/dolynkOrgLogin";
import { logger as baseLogger } from "../util/logger";
import { dolynkClient } from "./client";

const logger = baseLogger.child({ label: "DOLYNK-COMPANY-IDS" });

// companyId is not returned at registration time, so backfill it later by matching on account email.
export async function syncDolynkCompanyIds(): Promise<number> {
  if (!dolynkClient) {
    return 0;
  }

  const rows = await db
    .select({ id: dolynkOrgLogin.id, companyEmail: dolynkOrgLogin.companyEmail })
    .from(dolynkOrgLogin)
    .where(isNull(dolynkOrgLogin.companyId));
  if (rows.length === 0) {
    return 0;
  }

  const res = await dolynkClient.getCompanyList();
  if (!res.ok || !res.data.success) {
    logger.error(`getCompanyList failed: status=${res.status}, code=${res.data.code}, msg=${res.data.msg}`);
    return 0;
  }

  const idByEmail = new Map((res.data.data?.result ?? []).map(c => [c.accountEmail.toLowerCase(), c.companyId]));

  let updated = 0;
  for (const row of rows) {
    const companyId = row.companyEmail && idByEmail.get(row.companyEmail.toLowerCase());
    if (!companyId) {
      logger.warn(`No Dolynk company found for ${row.companyEmail}`);
      continue;
    }
    try {
      await db.update(dolynkOrgLogin).set({ companyId }).where(eq(dolynkOrgLogin.id, row.id));
      updated++;
    } catch (err) {
      logger.error(`Failed to update companyId for ${row.companyEmail}: ${err}`);
    }
  }

  return updated;
}
