import { z } from "@hono/zod-openapi";

import { zQueryArray } from "../util/zodHelpers";
import { ModelIdSchema } from "./common/modelId";

export enum SearchEntityType {
  Org = "org",
  Site = "site",
  Sensor = "sensor",
  Hub = "hub",
  Ajax = "ajax",
  User = "user",
}

export const SearchEntityTypeEnum = z.enum(Object.values(SearchEntityType));

export const ALL_SEARCH_ENTITY_TYPES: readonly SearchEntityType[] = Object.values(SearchEntityType);

const orgTreeSchema = z.array(ModelIdSchema);

// Non-numeric queries need at least 2 characters to keep trigram scans cheap, but numeric ids can be a single digit.
export const searchQuerySchema = z.object({
  q: z.string().refine(value => value.length >= 2 || /^\d+$/.test(value), {
    message: "Search must be at least 2 characters (or a numeric id)",
  }),
  types: zQueryArray(SearchEntityTypeEnum).default([...ALL_SEARCH_ENTITY_TYPES]),
  limit: z
    .string()
    .optional()
    .transform(val => (val ? Number(val) : 20))
    .pipe(z.number().int().min(1).max(50)),
});

const orgResultSchema = z.object({
  type: z.literal(SearchEntityType.Org),
  orgId: ModelIdSchema,
  name: z.string(),
  orgTree: orgTreeSchema,
});

const siteResultSchema = z.object({
  type: z.literal(SearchEntityType.Site),
  siteId: ModelIdSchema,
  name: z.string(),
  orgId: ModelIdSchema,
  orgTree: orgTreeSchema,
});

const sensorResultSchema = z.object({
  type: z.literal(SearchEntityType.Sensor),
  sensorId: ModelIdSchema,
  sensorIdStr: z.string(),
  name: z.string(),
  siteId: ModelIdSchema,
  siteName: z.string(),
  orgTree: orgTreeSchema,
});

const hubResultSchema = z.object({
  type: z.literal(SearchEntityType.Hub),
  hubId: ModelIdSchema,
  hubIdStr: z.string(),
  orgId: ModelIdSchema,
  siteId: ModelIdSchema.nullable(),
  orgTree: orgTreeSchema,
});

const ajaxResultSchema = z.object({
  type: z.literal(SearchEntityType.Ajax),
  ajaxId: ModelIdSchema,
  ajaxHubIdStr: z.string(),
  siteId: ModelIdSchema,
  siteName: z.string(),
  orgTree: orgTreeSchema,
});

const userResultSchema = z.object({
  type: z.literal(SearchEntityType.User),
  userId: ModelIdSchema,
  username: z.string(),
  fullName: z.string(),
  email: z.string(),
});

export const searchResultSchema = z.discriminatedUnion("type", [
  orgResultSchema,
  siteResultSchema,
  sensorResultSchema,
  hubResultSchema,
  ajaxResultSchema,
  userResultSchema,
]);

export type SearchResult = z.infer<typeof searchResultSchema>;

export const searchResponseSchema = z.object({
  results: z.array(searchResultSchema),
});

export type SearchResponse = z.infer<typeof searchResponseSchema>;
