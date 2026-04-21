import { z } from "@hono/zod-openapi";

import { zQueryArray } from "../util/zodHelpers";

export enum SearchEntityType {
  Org = "org",
  Site = "site",
  Sensor = "sensor",
  Hub = "hub",
  User = "user",
}

export const SearchEntityTypeEnum = z.enum(Object.values(SearchEntityType));

export const ALL_SEARCH_ENTITY_TYPES: readonly SearchEntityType[] = Object.values(SearchEntityType);

export const searchQuerySchema = z.object({
  q: z.string().min(2),
  types: zQueryArray(SearchEntityTypeEnum).default([...ALL_SEARCH_ENTITY_TYPES]),
  limit: z
    .string()
    .optional()
    .transform(val => (val ? Number(val) : 20))
    .pipe(z.number().int().min(1).max(50)),
});

const orgResultSchema = z.object({
  type: z.literal(SearchEntityType.Org),
  orgId: z.number(),
  name: z.string(),
  parentOrgId: z.number().nullable(),
  parentOrgName: z.string().nullable(),
});

const siteResultSchema = z.object({
  type: z.literal(SearchEntityType.Site),
  siteId: z.number(),
  name: z.string(),
  orgId: z.number(),
  orgName: z.string(),
  productName: z.string().nullable(),
});

const sensorResultSchema = z.object({
  type: z.literal(SearchEntityType.Sensor),
  sensorId: z.number(),
  sensorIdStr: z.string(),
  name: z.string(),
  siteName: z.string(),
});

const hubResultSchema = z.object({
  type: z.literal(SearchEntityType.Hub),
  hubId: z.number(),
  hubIdStr: z.string(),
  orgId: z.number(),
  orgName: z.string(),
});

const userResultSchema = z.object({
  type: z.literal(SearchEntityType.User),
  userId: z.number(),
  username: z.string(),
  fullName: z.string(),
  email: z.string(),
});

export const searchResultSchema = z.discriminatedUnion("type", [
  orgResultSchema,
  siteResultSchema,
  sensorResultSchema,
  hubResultSchema,
  userResultSchema,
]);

export type SearchResult = z.infer<typeof searchResultSchema>;

export const searchResponseSchema = z.object({
  results: z.array(searchResultSchema),
});

export type SearchResponse = z.infer<typeof searchResponseSchema>;
