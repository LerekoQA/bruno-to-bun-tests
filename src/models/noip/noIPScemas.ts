import { z } from "zod";

// --- Params / Inputs ---

export const CreateZoneParamsSchema = z.object({
  name: z.string(),
  requestPublication: z.boolean().optional(),
  nxTtl: z.number().optional(),
  serialEpoch: z.number().optional(),
  metadata: z.record(z.string(), z.string()).optional(),
});

export const RDataItemSchema = z.object({
  value: z.string(),
  label: z.string().optional(),
});

export const CreateRRSetParamsSchema = z.object({
  dnsType: z.string(),
  rdata: z.array(RDataItemSchema).optional(),
  ttl: z.number().optional(),
  metadata: z.record(z.string(), z.string()).optional(),
});

export const DdnsKeyTargetSchema = z.object({
  name: z.string(),
  zoneName: z.string(),
});

export const CreateDdnsKeyParamsSchema = z.object({
  targets: z.array(DdnsKeyTargetSchema),
  description: z.string().optional(),
});

export const ListDdnsKeysParamsSchema = z.object({
  offset: z.number().optional(),
  limit: z.number().optional(),
  sortCreatedAt: z.enum(["asc", "desc"]).optional(),
  filterDescription: z.string().optional(),
});

export const DdnsUpdateParamsSchema = z.object({
  hostname: z.union([z.string(), z.array(z.string())]),
  ddnsUsername: z.string(),
  ddnsPassword: z.string(),
  userAgent: z.string(),
  myip: z.string().optional(),
  myipv6: z.string().optional(),
  offline: z.boolean().optional(),
});

// --- Detail / Response models ---

export const ZoneDetailSchema = z.object({
  data: z.object({
    name: z.string(),
    zoneType: z.string(),
    isOwner: z.boolean(),
    nxTtl: z.number(),
    publicationState: z.string(),
    publicationFailure: z.string().nullish(),
    isWriteProhibited: z.boolean(),
    dnsNameCount: z.number().optional(),
    rdataCount: z.number().optional(),
    metadata: z.object({}).optional(),
    createdAt: z.string(),
    updatedAt: z.string(),
  }),
});

export const RDataRecordSchema = z.object({
  value: z.string(),
  label: z.string(),
  updateGroup: z.string().nullable(),
  updatedAt: z.string(),
});

export const RRSetSchema = z.object({
  name: z.string(),
  dnsType: z.string(),
  rdata: z.array(RDataRecordSchema),
  ttl: z.number(),
  updatedAt: z.string(),
});

export const DdnsKeyCredentialsSchema = z.object({
  username: z.string(),
  password: z.string().optional(),
});

export const DdnsKeySchema = z.object({
  description: z.string().optional(),
  credentials: DdnsKeyCredentialsSchema,
  targets: z.array(DdnsKeyTargetSchema).optional(),
  createdAt: z.string(),
});

export const CreateDdnsKeyResultSchema = z.object({
  description: z.string().optional(),
  credentials: z.object({
    username: z.string(),
    password: z.string(),
  }),
  createdAt: z.string(),
  warnings: z.array(z.string()).optional(),
});

export const ListDdnsKeysResultSchema = z.object({
  page: z.object({
    offset: z.number(),
    limit: z.number(),
    total: z.number(),
  }),
  data: z.array(DdnsKeySchema),
  warnings: z.array(z.string()).optional(),
});

export const DdnsUpdateResultSchema = z.object({
  token: z.string(),
  ip: z.string().optional(),
  raw: z.string(),
});

export const NoIpClientOptionsSchema = z.object({
  ddnsUrl: z.string().optional(),
  maxRetries: z.number().optional(),
  retryDelayMs: z.number().optional(),
});

// Generic NoIPResponse — pass any inner schema
export const NoIPResponseSchema = <T extends z.ZodTypeAny>(dataSchema: T) =>
  z.object({
    status: z.number(),
    data: dataSchema.optional(),
    error: z.instanceof(Error).optional(),
  });

// --- Inferred types (drop-in replacements for the interfaces) ---

export type CreateZoneParams = z.infer<typeof CreateZoneParamsSchema>;
export type RDataItem = z.infer<typeof RDataItemSchema>;
export type CreateRRSetParams = z.infer<typeof CreateRRSetParamsSchema>;
export type DdnsKeyTarget = z.infer<typeof DdnsKeyTargetSchema>;
export type CreateDdnsKeyParams = z.infer<typeof CreateDdnsKeyParamsSchema>;
export type ListDdnsKeysParams = z.infer<typeof ListDdnsKeysParamsSchema>;
export type DdnsUpdateParams = z.infer<typeof DdnsUpdateParamsSchema>;
export type ZoneDetail = z.infer<typeof ZoneDetailSchema>;
export type RDataRecord = z.infer<typeof RDataRecordSchema>;
export type RRSet = z.infer<typeof RRSetSchema>;
export type DdnsKeyCredentials = z.infer<typeof DdnsKeyCredentialsSchema>;
export type DdnsKey = z.infer<typeof DdnsKeySchema>;
export type CreateDdnsKeyResult = z.infer<typeof CreateDdnsKeyResultSchema>;
export type ListDdnsKeysResult = z.infer<typeof ListDdnsKeysResultSchema>;
export type DdnsUpdateResult = z.infer<typeof DdnsUpdateResultSchema>;
export type NoIpClientOptions = z.infer<typeof NoIpClientOptionsSchema>;
export type NoIPResponse<T> = { status: number; data?: T; error?: Error };
