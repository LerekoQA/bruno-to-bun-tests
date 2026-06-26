import { z } from "@hono/zod-openapi";
import { ModelIdSchema } from "../common/modelId";

export const VmsSiteSchema = z.object({
  siteId: ModelIdSchema,
  name: z.string(),
  enabled: z.boolean(),
  timezoneStr: z.string(),
  orgId: ModelIdSchema,
  orgName: z.string(),
  orgTree: z.array(ModelIdSchema),
  productName: z.string().nullable(),
  muteUntil: z.date().nullable(),
  emailExportRecipients: z.array(z.string()).nullable(),
  telegramEnabled: z.boolean(),
  auraEnabled: z.boolean(),
  alertIqEnabled: z.boolean(),
});

export type VmsSite = z.infer<typeof VmsSiteSchema>;
