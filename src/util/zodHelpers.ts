import { type ZodEnum, type ZodTypeAny, type ZodUnion, z } from "zod";
import { ModelIdSchema } from "../models/common/modelId";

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
    return Number.parseInt(val);
  }
  return val;
}, ModelIdSchema);

// Filters out non-matching elements of an array. For example, if the element is not a member of an enum
// Adapted from https://gist.github.com/flofehrenbacher/71f93f7a423cfc11e1dd018325c241ec
export function zodArrayIgnoreUnknown<T extends [string, ...string[]]>(zodEnum: ZodEnum<T>, minLength?: number) {
  let arrayType = z.array(zodEnum);
  if (minLength && minLength >= 1) {
    arrayType = z.array(zodEnum).min(minLength);
  }
  const isKnownItem = (item: unknown) => zodEnum.safeParse(item).success;
  return z.preprocess(val => toSafeArray(val).filter(isKnownItem), arrayType);
}

function toSafeArray(item: unknown): Array<unknown> {
  if (Array.isArray(item)) {
    return item;
  }
  return [item];
}
