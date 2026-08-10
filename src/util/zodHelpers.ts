import { zValidator } from "@hono/zod-validator";
import { parse } from "date-fns";
import { type ZodType, z } from "zod";

import { ModelIdSchema } from "../models/common/modelId";
import { toSnakeCase } from "./cases";
import { isUuidV7 } from "./uuidv7";

// String boolean type validator for query params
// An empty string is considered true, so a query param without a value is considered true
// e.g. "?verbose" is equivalent to "?verbose=true" or "?verbose=1"
export const zQueryBool = z.preprocess(val => {
  if (typeof val !== "string") {
    return val;
  }
  const lower = val.toLowerCase();
  const truthyValues = ["1", "true", "on", "yes", "y", ""];
  const falsyValues = ["0", "false", "off", "no", "n"];
  if (truthyValues.includes(lower)) {
    return true;
  }
  if (falsyValues.includes(lower)) {
    return false;
  }
  return val;
}, z.boolean());

// Our ID types are positive integers but passed as strings from the query params
export const zQueryId = z.preprocess(val => {
  if (typeof val === "string") {
    return Number(val);
  }
  return val;
}, ModelIdSchema);

export const zQueryNumber = z.preprocess(val => {
  if (typeof val === "string") {
    return Number(val);
  }
  return val;
}, z.number());

export const zEpochDate = z.union([z.string().transform(s => new Date(s).getTime()), z.number()]);

// Inverse of zQueryNumber: ES keyword mappings accept a JSON number and hand it straight back in `_source`,
// so a writer that skips str() leaves a number where we expect a string.
export const zLenientString = z.preprocess(val => {
  if (typeof val === "number") {
    return String(val);
  }
  return val;
}, z.string());

// Cameras are addressed by IP or by DDNS/domain name. z.hostname() covers IPv4 literals too,
// so only IPv6 needs adding. Note wireguard-server still validates `ip` only.
export const zHostOrIp = z.union([z.hostname(), z.ipv6()], {
  error: "Expected an IPv4 address, IPv6 address, or hostname",
});

export const zPortNumber = z.number().int().min(1).max(65535);

const trackIdRegex = /^(?<sensorIdStr>\S+)_(?<timeString>\d{8}_\d{6}\.\d+)_\S+_(track|cross_camera)_(?<trackNum>\d+)$/;
const trackIdTimestampFormat = "yyyyMMdd_HHmmss.SSSSSS";

export const zTrackId = z.preprocess(
  val => {
    if (typeof val !== "string") {
      return val;
    }
    const match = val.match(trackIdRegex);
    if (!match?.groups?.sensorIdStr || !match.groups.timeString || !match.groups.trackNum) {
      return val;
    }
    return {
      trackIdString: val,
      sensorIdStr: match.groups.sensorIdStr,
      timestamp: parse(match.groups.timeString, trackIdTimestampFormat, new Date()).getTime(),
      trackNum: Number(match.groups.trackNum),
    };
  },
  z.object({
    trackIdString: z.string(),
    sensorIdStr: z.string(),
    timestamp: z.number(),
    trackNum: z.number().int().nonnegative(),
  }),
);

// Detail/share routes accept either a UUIDv7 event id (Timescale) or a legacy
// trackId (Elasticsearch). The boolean tells the handler which store to use.
// Once we deprecate Elasticsearch, this can be simplified to just a UUIDv7.
export const zEventIdParam = z.string().transform((val, ctx): { value: string; isUuid: boolean } => {
  if (isUuidV7(val)) {
    return { value: val, isUuid: true };
  }
  if (trackIdRegex.test(val)) {
    return { value: val, isUuid: false };
  }
  ctx.addIssue({ code: "custom", message: "Expected a UUIDv7 event id or a track id" });
  return z.NEVER;
});

// Normalizes query parameters with [] suffix (e.g., siteIds[] -> siteIds)
// Used to support both array-style params (?key[]=val1&key[]=val2) and comma-separated (?key=val1,val2)
export function normalizeArrayQueryParams<T extends z.ZodRawShape>(schema: z.ZodObject<T>) {
  return z.preprocess(data => {
    const normalized: Record<string, unknown> = {};

    for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
      const match = key.match(/^(?<arrayKeyName>.+)\[]$/);

      if (match) {
        const arrayKeyName = match?.groups?.arrayKeyName ?? key;
        const values = Array.isArray(value) ? value : [value];

        if (normalized[arrayKeyName]) {
          if (Array.isArray(normalized[arrayKeyName])) {
            (normalized[arrayKeyName] as unknown[]).push(...values);
          } else {
            normalized[arrayKeyName] = [normalized[arrayKeyName], ...values];
          }
        } else {
          normalized[arrayKeyName] = values;
        }
      } else {
        normalized[key] = value;
      }
    }

    return normalized;
  }, schema);
}

// Custom validator that wraps the default zod validator with array normalization
// This turns split array params into a single param
// e.g., ?siteIds[]=1&siteIds[]=2 -> { siteIds: [1, 2] }
export function zQueryValidator<T extends z.ZodRawShape>(schema: z.ZodObject<T>) {
  return zValidator("query", normalizeArrayQueryParams(schema));
}

// Coerces a comma-separated query string into an array, applying the given schema to each element
// Also strips optional surrounding square brackets
// e.g., ?siteIds=1,2 -> { siteIds: [1, 2] }
// Note that this does not natively support array-style params (e.g., ?siteIds[]=1&siteIds[]=2), we normalize these params
// in zQueryValidator instead
export function zQueryArray<T extends z.ZodTypeAny>(elementSchema: T, minLength = 1) {
  return z.preprocess(val => parseQueryArray(val), z.array(elementSchema).min(minLength));
}

function parseQueryArray(val: unknown): unknown[] {
  if (val === undefined || val === null) {
    return [];
  }
  if (Array.isArray(val)) {
    return val;
  }
  if (typeof val === "string") {
    // Strip surrounding [] if present
    const cleaned = val.replace(/^\[|]$/g, "");
    if (cleaned === "") {
      return [];
    }
    return cleaned.split(",").map(s => s.trim());
  }
  return [val];
}

// Filters out non-matching elements of an array. For example, if the element is not a member of an enum
// Adapted from https://gist.github.com/flofehrenbacher/71f93f7a423cfc11e1dd018325c241ec
export function zodArrayIgnoreUnknown<T extends ZodType>(schema: T, minLength?: number) {
  let arrayType = z.array(schema);
  if (minLength && minLength >= 1) {
    arrayType = z.array(schema).min(minLength);
  }
  const isKnownItem = (item: unknown) => schema.safeParse(item).success;
  return z.preprocess(val => toSafeArray(val).filter(isKnownItem), arrayType);
}

export function toSafeArray(item: unknown): Array<unknown> {
  if (Array.isArray(item)) {
    return item;
  }
  return [item];
}

// zQueryCursor constructs a schema for a cursor query param
// It takes a schema for the cursor object and returns a schema for the cursor query param
// The cursor is a base64url encoded JSON string
export function zQueryCursor<T extends z.ZodTypeAny>(elementSchema: T) {
  return z
    .string()
    .optional()
    .transform(val => {
      if (!val) {
        return undefined;
      }
      try {
        const decoded = Buffer.from(val, "base64url").toString("utf-8");
        const parsed = JSON.parse(decoded);
        return elementSchema.parse(parsed);
      } catch {
        return undefined;
      }
    });
}

export function buildQueryCursor(cursorObj: Record<string, unknown>) {
  if (!Object.keys(cursorObj).length) {
    return undefined;
  }
  return Buffer.from(JSON.stringify(cursorObj)).toString("base64url");
}

export function getSchemaKeys<T extends z.ZodObject<z.ZodRawShape>>(schema: T, convertCase = false): string[] {
  const keys = Object.keys(schema.shape);
  if (!convertCase) {
    return keys;
  }
  return keys.map(key => toSnakeCase(key));
}
