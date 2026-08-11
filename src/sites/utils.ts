import { getAccountKeyholderSecrets } from "db/queries/accountKeyholders";
import { getSiteOrgContext } from "db/queries/sites";
import { AccountKeyholderSecretField } from "db/schemas/accountKeyholders";
import { logAccountKeyholderActionActivity } from "elastic/userActivity";
import { canAccessSite } from "guards/siteAccess";
import type { Context } from "hono";
import type { ValidatedVariables } from "middleware/decodeUser";
import type { ModelId } from "models/common/modelId";
import { AccountKeyholderActivityAction } from "models/elastic/userActivity";
import { addLogContext } from "util/logger";
import type { Logger } from "winston";

import { decryptAccountKeyholderSecret, encryptAccountKeyholderSecret } from "accountKeyholders/secrets";

// undefined leaves the key untouched (omitted from the DB .values()/.set() call), null passes
// through as an explicit clear, a string gets encrypted.
async function encryptOptionalSecret(value: string | null | undefined): Promise<string | null | undefined> {
  if (value === undefined || value === null) {
    return value;
  }

  return encryptAccountKeyholderSecret(value);
}

export async function encryptIncomingSecrets<T extends { passcode?: string | null; duressPasscode?: string | null }>(data: T) {
  const [passcode, duressPasscode] = await Promise.all([encryptOptionalSecret(data.passcode), encryptOptionalSecret(data.duressPasscode)]);
  return { ...data, passcode, duressPasscode };
}

type RevealLogContext = {
  byUserId: number;
  byUsername: string;
  byEntryOrgId?: number;
  siteName?: string;
  orgId?: number;
  orgName?: string;
};

export async function revealAccountKeyholderSecret(
  c: Context,
  siteId: number,
  accountKeyholderId: number,
  field: AccountKeyholderSecretField,
  logContext: RevealLogContext | undefined,
  routeLogger: Logger,
) {
  // This is a GET that returns decrypted secret material — override the default HTTP-cacheable
  // behavior of GET so no browser/proxy/CDN in the request path ever stores the response.
  c.header("Cache-Control", "no-store");

  try {
    const secrets = await getAccountKeyholderSecrets(accountKeyholderId);
    if (!secrets || secrets.siteId !== siteId) {
      return c.json({ errorMessage: "Key account holder not found" }, 404);
    }

    const encryptedValue = field === AccountKeyholderSecretField.Passcode ? secrets.passcode : secrets.duressPasscode;
    if (!encryptedValue) {
      return c.json({ errorMessage: "Not set" }, 404);
    }

    const value = await decryptAccountKeyholderSecret(encryptedValue);
    routeLogger.info(`Revealed key account holder ${field} id=${accountKeyholderId} siteId=${siteId}`);

    if (logContext) {
      await logAccountKeyholderActionActivity(
        {
          siteId,
          ...logContext,
          activityDetail: { action: AccountKeyholderActivityAction.Reveal, accountKeyholderId, field },
        },
        routeLogger,
      );
    }

    return c.json({ value });
  } catch (err) {
    routeLogger.error(`Failed to reveal key account holder ${field} siteId=${siteId} accountKeyholderId=${accountKeyholderId}:`, err);
    return c.json({ errorMessage: "Failed to reveal key account holder secret" }, 500);
  }
}

export async function handleAccountKeyholderReveal(
  c: Context<{ Variables: ValidatedVariables }>,
  siteId: ModelId,
  accountKeyholderId: ModelId,
  field: AccountKeyholderSecretField,
  logger: Logger,
) {
  const { userId, username, entryOrgId } = c.var.user;
  addLogContext(c, { siteId, accountKeyholderId });

  const siteAccess = await canAccessSite(siteId, c);
  if (!siteAccess) {
    logger.warn(`Forbidden key account holder ${field} reveal siteId=${siteId} accountKeyholderId=${accountKeyholderId}`);
    return c.json({ errorMessage: "Forbidden" }, 403);
  }

  const siteOrgContext = await getSiteOrgContext(siteId);
  return revealAccountKeyholderSecret(
    c,
    siteId,
    accountKeyholderId,
    field,
    { byUserId: userId, byUsername: username, byEntryOrgId: entryOrgId, ...siteOrgContext },
    logger,
  );
}
