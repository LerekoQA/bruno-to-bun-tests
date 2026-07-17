import { zValidator } from "@hono/zod-validator";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";

import { db } from "../db";
import { dolynkOrgLogin } from "../db/schemas/dolynkOrgLogin";
import { dolynkClient } from "../dolynk/client";
import { encryptDolynkSecret } from "../dolynk/secrets";
import { canAccessOrg } from "../guards/orgAccess";
import { checkPermissions } from "../middleware/checkPermissions";
import type { ValidatedVariables } from "../middleware/decodeUser";
import { Permissions, Resource } from "../models/user/permissions";
import { logger as baseLogger } from "../util/logger";

const logger = baseLogger.child({ label: "DOLYNK-ROUTER" });
const dolynkRouter = new Hono<{ Variables: ValidatedVariables }>();
const dolynkLanguageCodes = z.enum([
  "en-US",
  "zh-CN",
  "fr-FR",
  "th-TH",
  "my-MM",
  "vi-VN",
  "ru-RU",
  "nl-NL",
  "de-DE",
  "hu-HU",
  "it-IT",
  "es-ES",
  "pt-PT",
  "uk-UA",
  "ar-SA",
  "pl-PL",
  "tr-TR",
  "he-IL",
  "ro-RO",
]);

dolynkRouter.post(
  "/monitor-email",
  checkPermissions([Resource.Org, Permissions.Update]),
  zValidator("json", z.object({ email: z.email() })),
  async c => {
    const orgId = c.var.user.entryOrgId;
    if (!(await canAccessOrg(orgId, c))) {
      return c.json({ error: "Unauthorized" }, 401);
    }

    if (!dolynkClient) {
      return c.json({ message: "Dolynk client is not configured" }, 503);
    }

    const { email } = c.req.valid("json");

    const res = await dolynkClient.getEmailCode(email);
    if (!res.ok || !res.data.success) {
      logger.error(`getEmailCode failed for ${email}: status=${res.status}, code=${res.data.code}, msg=${res.data.msg}`);
      return c.json({ message: res.data.msg }, 400);
    }

    const [existing] = await db.select({ id: dolynkOrgLogin.id }).from(dolynkOrgLogin).where(eq(dolynkOrgLogin.orgId, orgId));
    if (existing) {
      await db.update(dolynkOrgLogin).set({ companyEmail: email }).where(eq(dolynkOrgLogin.id, existing.id));
    } else {
      await db.insert(dolynkOrgLogin).values({ orgId, companyEmail: email });
    }

    return c.json({ data: res.data });
  },
);

dolynkRouter.get("/org-details", checkPermissions([Resource.Org, Permissions.Read]), async c => {
  const orgId = c.var.user.entryOrgId;
  if (!(await canAccessOrg(orgId, c))) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  const [row] = await db.select().from(dolynkOrgLogin).where(eq(dolynkOrgLogin.orgId, orgId));
  if (!row) {
    return c.json({ data: null });
  }
  return c.json({
    data: {
      companyId: row.companyId,
      companyEmail: row.companyEmail,
    },
  });
});

dolynkRouter.post(
  "/org-details",
  checkPermissions([Resource.Org, Permissions.Update]),
  zValidator(
    "json",
    z.object({
      companyEmail: z.email(),
      password: z.string().min(1),
    }),
  ),
  async c => {
    const orgId = c.var.user.entryOrgId;
    if (!(await canAccessOrg(orgId, c))) {
      return c.json({ error: "Unauthorized" }, 401);
    }

    const { companyEmail, password } = c.req.valid("json");

    let encryptedPassword: string;
    try {
      encryptedPassword = await encryptDolynkSecret(password);
    } catch (err) {
      logger.error("Failed to encrypt Dolynk password", { err });
      return c.json({ message: "Encryption key not configured" }, 503);
    }

    const result = await db
      .update(dolynkOrgLogin)
      .set({ companyEmail, password: encryptedPassword })
      .where(eq(dolynkOrgLogin.orgId, orgId))
      .returning({ id: dolynkOrgLogin.id });

    if (!result.length) {
      return c.json({ message: "Dolynk org details not found" }, 404);
    }

    return c.json({ message: "Dolynk org details updated" });
  },
);

dolynkRouter.get("/area/countries", checkPermissions([Resource.Org, Permissions.Read]), async c => {
  const orgId = c.var.user.entryOrgId;
  if (!(await canAccessOrg(orgId, c))) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  if (!dolynkClient) {
    return c.json({ message: "Dolynk client is not configured" }, 503);
  }
  const res = await dolynkClient.getAreaInfo({ type: "1" });
  if (!res.ok || !res.data.success) {
    return c.json({ message: res.data.msg }, 400);
  }
  return c.json({ data: res.data });
});

dolynkRouter.get(
  "/area/states",
  checkPermissions([Resource.Org, Permissions.Read]),
  zValidator("query", z.object({ countryCode: z.string().min(1) })),
  async c => {
    const orgId = c.var.user.entryOrgId;
    if (!(await canAccessOrg(orgId, c))) {
      return c.json({ error: "Unauthorized" }, 401);
    }
    if (!dolynkClient) {
      return c.json({ message: "Dolynk client is not configured" }, 503);
    }
    const { countryCode } = c.req.valid("query");
    const res = await dolynkClient.getAreaInfo({ type: "2", countryCode });
    if (!res.ok || !res.data.success) {
      return c.json({ message: res.data.msg }, 400);
    }
    return c.json({ data: res.data });
  },
);

dolynkRouter.get(
  "/area/cities",
  checkPermissions([Resource.Org, Permissions.Read]),
  zValidator("query", z.object({ countryCode: z.string().min(1), stateCode: z.string().min(1) })),
  async c => {
    const orgId = c.var.user.entryOrgId;
    if (!(await canAccessOrg(orgId, c))) {
      return c.json({ error: "Unauthorized" }, 401);
    }
    if (!dolynkClient) {
      return c.json({ message: "Dolynk client is not configured" }, 503);
    }
    const { countryCode, stateCode } = c.req.valid("query");
    const res = await dolynkClient.getAreaInfo({ type: "3", countryCode, stateCode });
    if (!res.ok || !res.data.success) {
      return c.json({ message: res.data.msg }, 400);
    }
    return c.json({ data: res.data });
  },
);

const businessCoverageAreaSchema = z.object({
  countryCodeBiz: z.string().min(1),
  stateCodeBiz: z.string().min(1),
  cityCodeBiz: z.string().min(1),
});

dolynkRouter.post(
  "/register-arc",
  checkPermissions([Resource.Org, Permissions.Update]),
  zValidator(
    "json",
    z.object({
      companyName: z.string().min(1),
      accountEmail: z.email(),
      username: z.string().min(1),
      password: z.string().min(1),
      msgCode: z.string().min(1),
      companyAddress: z.string().min(1),
      countryCode: z.string().min(1),
      stateCode: z.string().min(1),
      cityCode: z.string().min(1),
      languageCode: dolynkLanguageCodes,
      businessCoverageAreas: z.array(businessCoverageAreaSchema).min(1),
    }),
  ),
  async c => {
    const orgId = c.var.user.entryOrgId;
    if (!(await canAccessOrg(orgId, c))) {
      return c.json({ error: "Unauthorized" }, 401);
    }

    if (!dolynkClient) {
      return c.json({ message: "Dolynk client is not configured" }, 503);
    }

    const payload = c.req.valid("json");

    // Encrypt before calling registerArc so a missing/broken encryption key
    // fails fast instead of after the account has already been registered.
    let encryptedPassword: string;
    try {
      encryptedPassword = await encryptDolynkSecret(payload.password);
    } catch (err) {
      logger.error("Failed to encrypt Dolynk password", { err });
      return c.json({ message: "Encryption key not configured" }, 503);
    }

    const res = await dolynkClient.registerArc(payload);
    if (!res.ok || !res.data.success) {
      logger.error(`registerArc failed: status=${res.status}, code=${res.data.code}, msg=${res.data.msg}`);
      return c.json({ message: res.data.msg }, 400);
    }
    const values = {
      orgId,
      companyId: res.data.data?.companyId ?? null,
      companyEmail: payload.accountEmail,
      password: encryptedPassword,
      username: payload.username,
      companyName: payload.companyName,
      companyAddress: payload.companyAddress,
      countryCode: payload.countryCode,
      stateCode: payload.stateCode,
      cityCode: payload.cityCode,
      languageCode: payload.languageCode,
      businessCoverageAreas: payload.businessCoverageAreas,
    };

    const [existing] = await db.select({ id: dolynkOrgLogin.id }).from(dolynkOrgLogin).where(eq(dolynkOrgLogin.orgId, orgId));
    if (existing) {
      await db.update(dolynkOrgLogin).set(values).where(eq(dolynkOrgLogin.id, existing.id));
    } else {
      await db.insert(dolynkOrgLogin).values(values);
    }

    return c.json({ data: res.data });
  },
);

export default dolynkRouter;
